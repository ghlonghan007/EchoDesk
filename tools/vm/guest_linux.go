//go:build linux && arm64

// An ephemeral initramfs test, only for a disposable arm64 Linux VM.
package main

import (
	"errors"
	"fmt"
	"os"
	"syscall"
	"time"
	"unsafe"
)

func check(err error) {
	if err != nil {
		panic(err)
	}
}

func checkShare() {
	check(os.Mkdir("/share", 0755))
	// Request rw here so the rejection must come from the host-exported share.
	check(syscall.Mount("echo-test", "/share", "virtiofs", 0, ""))
	data, err := os.ReadFile("/share/example.txt")
	check(err)
	if string(data) != "echo-test" {
		panic("wrong fixture")
	}
	err = os.WriteFile("/share/write-test", []byte("unexpected"), 0600)
	if !os.IsPermission(err) && !errors.Is(err, syscall.EROFS) {
		panic(fmt.Sprintf("expected read-only rejection, got %v", err))
	}
	fmt.Println("ECHO_SHARE_OK", err)
}

// Linux arm64 uinput ABI. Create our own device and read back only its events.
func ioctl(fd, request, arg uintptr) {
	_, _, errno := syscall.Syscall(syscall.SYS_IOCTL, fd, request, arg)
	if errno != 0 {
		panic(fmt.Sprintf("ioctl %#x: %v", request, errno))
	}
}

type event struct {
	Time       syscall.Timeval
	Type, Code uint16
	Value      int32
}

func checkInput() {
	for _, name := range []string{"evdev", "uinput"} {
		data, err := os.ReadFile("/" + name + ".ko")
		check(err)
		var params byte
		_, _, errno := syscall.Syscall(syscall.SYS_INIT_MODULE, uintptr(unsafe.Pointer(&data[0])), uintptr(len(data)), uintptr(unsafe.Pointer(&params)))
		if errno != 0 {
			panic(fmt.Sprintf("load %s: %v", name, errno))
		}
	}
	dev, err := os.OpenFile("/dev/uinput", os.O_WRONLY, 0)
	check(err)
	defer dev.Close()
	fd := dev.Fd()
	const keyA, btnLeft = 30, 272
	const setEvent, setKey, setRel = 0x40045564, 0x40045565, 0x40045566
	ioctl(fd, setEvent, 1)
	ioctl(fd, setEvent, 2)
	ioctl(fd, setKey, keyA)
	ioctl(fd, setKey, btnLeft)
	ioctl(fd, setRel, 0)
	ioctl(fd, setRel, 1)
	// uinput_user_dev: name, input_id, ff_effects_max, four ABS arrays.
	var info [1116]byte
	copy(info[:], "echo-guest-test")
	info[80] = 6 // BUS_VIRTUAL
	_, err = dev.Write(info[:])
	check(err)
	ioctl(fd, 0x5501, 0) // UI_DEV_CREATE
	defer ioctl(fd, 0x5502, 0)
	var reader *os.File
	for i := 0; i < 100 && reader == nil; i++ {
		entries, _ := os.ReadDir("/sys/class/input")
		for _, e := range entries {
			name, _ := os.ReadFile("/sys/class/input/" + e.Name() + "/device/name")
			if string(name) == "echo-guest-test\n" {
				reader, err = os.OpenFile("/dev/input/"+e.Name(), os.O_RDONLY|syscall.O_NONBLOCK, 0)
				if err == nil {
					break
				}
			}
		}
		if reader == nil {
			time.Sleep(10 * time.Millisecond)
		}
	}
	if reader == nil {
		panic("guest event device missing")
	}
	defer reader.Close()
	for round := 1; round <= 5; round++ {
		fmt.Println("ECHO_IDLE", round)
		time.Sleep(250 * time.Millisecond)
		fmt.Println("ECHO_ACTIVE", round)
		time.Sleep(100 * time.Millisecond)
		sendAndCheck(dev, reader, int32(round*13))
		time.Sleep(150 * time.Millisecond)
	}
	fmt.Println("ECHO_INPUT_OK rounds=5 left=down/up keyA=down/up")
}

func sendAndCheck(dev, reader *os.File, delta int32) {
	const keyA, btnLeft = 30, 272
	want := []event{{Type: 2, Value: delta}, {Type: 1, Code: btnLeft, Value: 1}, {Type: 1, Code: btnLeft},
		{Type: 1, Code: keyA, Value: 1}, {Type: 1, Code: keyA}, {}}
	raw := unsafe.Slice((*byte)(unsafe.Pointer(&want[0])), len(want)*int(unsafe.Sizeof(event{})))
	_, err := dev.Write(raw)
	check(err)
	var received [16]event
	n, err := reader.Read(unsafe.Slice((*byte)(unsafe.Pointer(&received[0])), int(unsafe.Sizeof(received))))
	check(err)
	if n != len(raw) {
		panic(fmt.Sprintf("event bytes: %d", n))
	}
	for i, w := range want {
		received[i].Time = syscall.Timeval{}
		if received[i] != w {
			panic(fmt.Sprintf("event %d: %+v", i, received[i]))
		}
	}
}

func test(name string, f func()) {
	defer func() {
		if err := recover(); err != nil {
			fmt.Println("ECHO_FAIL", name, err)
		}
	}()
	f()
}

func main() {
	if os.Getpid() != 1 {
		os.Exit(2)
	}
	check(syscall.Mount("devtmpfs", "/dev", "devtmpfs", 0, ""))
	out, err := os.OpenFile("/dev/hvc0", os.O_WRONLY, 0)
	check(err)
	os.Stdout = out
	fmt.Println("ECHO_BEGIN")
	check(syscall.Mount("sysfs", "/sys", "sysfs", 0, ""))
	test("share", checkShare)
	test("input", checkInput)
	fmt.Println("ECHO_DONE")
	for {
		time.Sleep(time.Hour)
	}
}
