import AppKit
import Virtualization

let GiB: UInt64 = 1 << 30

struct Failure: LocalizedError {
    let errorDescription: String?
    init(_ message: String) { errorDescription = message }
}

@main @MainActor
struct Probe {
    static func fixture(_ directory: URL, tag: String) throws -> VZVirtioFileSystemDeviceConfiguration {
        let folder = directory.appendingPathComponent("fixture")
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: false)
        try Data("echo-test".utf8).write(to: folder.appendingPathComponent("example.txt"))
        let fs = VZVirtioFileSystemDeviceConfiguration(tag: tag)
        fs.share = VZSingleDirectoryShare(directory: VZSharedDirectory(url: folder, readOnly: true))
        return fs
    }

    static func checkLinux(_ directory: URL, kernel: URL) async throws {
        let loader = VZLinuxBootLoader(kernelURL: kernel)
        loader.initialRamdiskURL = directory.appendingPathComponent("initrd")
        loader.commandLine = "console=hvc0 quiet rdinit=/init panic=-1"
        let config = VZVirtualMachineConfiguration()
        config.bootLoader = loader
        config.cpuCount = 1
        config.memorySize = GiB
        config.directorySharingDevices = [try fixture(directory, tag: "echo-test")]
        let log = directory.appendingPathComponent("console")
        try Data().write(to: log)
        let handle = try FileHandle(forWritingTo: log)
        defer { try? handle.close() }
        let port = VZVirtioConsoleDeviceSerialPortConfiguration()
        port.attachment = VZFileHandleSerialPortAttachment(fileHandleForReading: nil, fileHandleForWriting: handle)
        config.serialPorts = [port]
        try config.validate()
        let vm = VZVirtualMachine(configuration: config)
        try await vm.start()
        var transcript = ""
        // Only retain changed/unchanged flags. Never record host input or coordinates.
        var cursorChanges = Set<String>()
        var appChanges = Set<String>()
        var sampled = Set<String>()
        var cursor = NSEvent.mouseLocation
        var app = NSWorkspace.shared.frontmostApplication?.processIdentifier
        do {
            for _ in 0..<1000 {
                try await Task.sleep(nanoseconds: 20_000_000)
                transcript = try String(contentsOf: log, encoding: .utf8)
                let nextCursor = NSEvent.mouseLocation
                let nextApp = NSWorkspace.shared.frontmostApplication?.processIdentifier
                if let line = transcript.split(whereSeparator: { $0.isNewline }).last,
                   line.hasPrefix("ECHO_IDLE ") || line.hasPrefix("ECHO_ACTIVE ") {
                    let phase = String(line)
                    sampled.insert(phase)
                    if cursor != nextCursor { cursorChanges.insert(phase) }
                    if app == nil || app != nextApp { appChanges.insert(phase) }
                }
                cursor = nextCursor
                app = nextApp
                if transcript.contains("ECHO_DONE") || transcript.contains("Kernel panic") || vm.state == .stopped { break }
            }
        } catch {
            if vm.canStop { try? await vm.stop() }
            throw error
        }
        if vm.canStop { try await vm.stop() }
        for phase in ["ECHO_IDLE", "ECHO_ACTIVE"] {
            let windows = Set((1...5).map { "\(phase) \($0)" })
            let count = sampled.intersection(windows).count
            let moved = cursorChanges.intersection(windows).count
            let switched = appChanges.intersection(windows).count
            print("Host observation \(phase): sampled=\(count)/5 cursorChanged=\(moved) appChangedOrUnknown=\(switched)")
        }
        print(transcript.suffix(1500))
        let fixture = directory.appendingPathComponent("fixture")
        let names = try FileManager.default.contentsOfDirectory(atPath: fixture.path)
        guard names == ["example.txt"], transcript.contains("ECHO_SHARE_OK"),
              transcript.contains("ECHO_INPUT_OK"), transcript.contains("ECHO_DONE") else {
            throw Failure("guest checks incomplete")
        }
        print("PASS Linux only: guest input loopback + read-only share")
    }

    static func checkFirmware(_ directory: URL) async throws {
        let config = VZVirtualMachineConfiguration()
        let loader = VZEFIBootLoader()
        loader.variableStore = try VZEFIVariableStore(
            creatingVariableStoreAt: directory.appendingPathComponent("efi"), options: [])
        config.bootLoader = loader
        config.cpuCount = 1
        config.memorySize = GiB
        config.keyboards = [VZUSBKeyboardConfiguration()]
        config.pointingDevices = [VZUSBScreenCoordinatePointingDeviceConfiguration()]
        try config.validate()
        let vm = VZVirtualMachine(configuration: config)
        try await vm.start()
        do {
            guard vm.state == .running else { throw Failure("EFI did not start") }
            try await vm.pause()
            guard vm.state == .paused else { throw Failure("EFI did not pause") }
            try await vm.resume()
            guard vm.state == .running else { throw Failure("EFI did not resume") }
        } catch {
            if vm.canStop { try? await vm.stop() }
            throw error
        }
        try await vm.stop()
        guard vm.state == .stopped else { throw Failure("EFI did not stop") }
        print("PASS firmware: running -> paused -> running -> stopped (no guest OS)")
    }

    static func checkMac(_ directory: URL, image: VZMacOSRestoreImage) throws {
        guard let requirements = image.mostFeaturefulSupportedConfiguration else {
            throw Failure("unsupported restore image")
        }
        print("Image: \(image.url.lastPathComponent) build=\(image.buildVersion) minimumCPU=\(requirements.minimumSupportedCPUCount) minimumRAM=\(requirements.minimumSupportedMemorySize / GiB)GiB")
        guard requirements.minimumSupportedCPUCount <= 4, requirements.minimumSupportedMemorySize <= 8 * GiB else {
            throw Failure("image exceeds the proposed 4 CPU / 8 GiB profile")
        }
        let config = VZVirtualMachineConfiguration()
        config.cpuCount = 4
        config.memorySize = 8 * GiB
        config.bootLoader = VZMacOSBootLoader()
        let platform = VZMacPlatformConfiguration()
        platform.hardwareModel = requirements.hardwareModel
        platform.machineIdentifier = VZMacMachineIdentifier()
        platform.auxiliaryStorage = try VZMacAuxiliaryStorage(
            creatingStorageAt: directory.appendingPathComponent("aux"),
            hardwareModel: platform.hardwareModel, options: [])
        config.platform = platform
        let display = VZMacGraphicsDeviceConfiguration()
        display.displays = [VZMacGraphicsDisplayConfiguration(widthInPixels: 1440, heightInPixels: 900, pixelsPerInch: 110)]
        config.graphicsDevices = [display]
        config.keyboards = [VZUSBKeyboardConfiguration()]
        config.pointingDevices = [VZUSBScreenCoordinatePointingDeviceConfiguration()]
        let disk = directory.appendingPathComponent("sparse.img")
        try Data().write(to: disk, options: .withoutOverwriting)
        let file = try FileHandle(forWritingTo: disk)
        try file.truncate(atOffset: 64 * GiB)
        try file.close()
        let attachment = try VZDiskImageStorageDeviceAttachment(url: disk, readOnly: false)
        config.storageDevices = [VZVirtioBlockDeviceConfiguration(attachment: attachment)]
        config.directorySharingDevices = [try fixture(directory, tag: VZVirtioFileSystemDeviceConfiguration.macOSGuestAutomountTag)]
        try config.validate()
        print("PASS macOS configuration: 4 CPU, 8 GiB, 64 GiB sparse disk, 1440x900, USB keyboard + pointer, read-only fixture")
    }

    static func reportMediaSize(_ url: URL) async {
        // Ask only for the advertised size. Never fetch the restore image here.
        guard url.scheme == "https" else { return }
        var request = URLRequest(url: url, timeoutInterval: 10)
        request.httpMethod = "HEAD"
        guard let (_, response) = try? await URLSession.shared.data(for: request),
              let http = response as? HTTPURLResponse, http.statusCode == 200,
              response.expectedContentLength > 0 else {
            print("Image download size unavailable")
            return
        }
        print(String(format: "Image download size: %.2f GiB",
                     Double(response.expectedContentLength) / Double(GiB)))
    }

    static func main() async {
        setbuf(stdout, nil)
        let args = CommandLine.arguments
        let directory = URL(fileURLWithPath: args[1], isDirectory: true)
        guard VZVirtualMachine.isSupported else {
            print("FAIL host: Virtualization.framework unavailable")
            exit(1)
        }
        let free = try? directory.resourceValues(forKeys: [.volumeAvailableCapacityKey]).volumeAvailableCapacity
        print("PASS host: \(ProcessInfo.processInfo.physicalMemory / GiB) GiB RAM, \((free ?? 0) / Int(GiB)) GiB free on temporary volume")
        DispatchQueue.global().asyncAfter(deadline: .now() + 90) {
            print("FAIL probe timeout")
            exit(1)
        }
        if args.count == 4 && args[2] == "--linux" {
            do { try await checkLinux(directory, kernel: URL(fileURLWithPath: args[3])) }
            catch { print("FAIL Linux: \(error)"); exit(1) }
            return
        }
        var failed = false
        do { try await checkFirmware(directory) }
        catch {
            print("FAIL firmware: \(error)")
            failed = true
        }
        do {
            let image: VZMacOSRestoreImage
            if args.count > 2 {
                image = try await VZMacOSRestoreImage.image(from: URL(fileURLWithPath: args[2]))
            } else {
                image = try await VZMacOSRestoreImage.latestSupported
            }
            try checkMac(directory, image: image)
            await reportMediaSize(image.url)
        } catch {
            print("FAIL macOS configuration: \(error)")
            failed = true
        }
        print("NOT TESTED: macOS desktop, guest input isolation, shared file access, applications, PiP")
        if failed { exit(1) }
    }
}
