#import <AppKit/AppKit.h>
#import <ApplicationServices/ApplicationServices.h>
#import <ScreenCaptureKit/ScreenCaptureKit.h>

// Reuse Echo's native capture and MP4 implementations; the browser uses a fresh profile.
extern void echo_window_call(int, uint64_t, void *, void (*)(void *, const void *, size_t));
extern void *echo_movie_create(const char *);
extern int echo_movie_append(void *, const unsigned char *, size_t, int64_t);
extern int echo_movie_finish(void *, int64_t);

static double now(void) { return NSProcessInfo.processInfo.systemUptime; }
static pid_t front(void) { return NSWorkspace.sharedWorkspace.frontmostApplication.processIdentifier; }
static void waitFor(double interval) {
    double until = now() + interval;
    while (now() < until)
        [NSRunLoop.mainRunLoop runUntilDate:[NSDate dateWithTimeIntervalSinceNow:0.015]];
}
static void check(BOOL condition, NSString *message) {
    if (!condition)
        @throw [NSException exceptionWithName:@"Lab" reason:message userInfo:nil];
}
static void receive(void *context, const void *bytes, size_t n) {
    NSMutableArray *box = CFBridgingRelease(context);
    [box addObject:[NSData dataWithBytes:bytes length:n]];
}
static id capture(int op, uint64_t key) {
    NSMutableArray *box = [NSMutableArray array];
    echo_window_call(op, key, (__bridge_retained void *)box, receive);
    double end = now() + 6;
    while (!box.count && now() < end)
        waitFor(.012);
    check(box.count, @"窗口回执超时");
    if (op == 6)
        return box.firstObject;
    return [NSJSONSerialization JSONObjectWithData:box.firstObject options:0 error:nil];
}
extern void echo_control_call(uint64_t,const char *,void *, void (*)(void *, const void *, size_t));
static NSDictionary *control(uint64_t stream,NSDictionary *args) {
    NSMutableArray *box=[NSMutableArray array];
    NSData *data=[NSJSONSerialization dataWithJSONObject:args options:0 error:nil];
    NSString *json=[[NSString alloc]initWithData:data encoding:NSUTF8StringEncoding];
    echo_control_call(stream,json.UTF8String,(__bridge_retained void *)box,receive);
    double end=now()+7;
    while(!box.count && now()<end)waitFor(.015);
    check(box.count,@"控件回执超时");
    return [NSJSONSerialization JSONObjectWithData:box.firstObject options:0 error:nil];
}
static NSString *identifier(NSArray *controls, NSString *name){
    for(NSDictionary *item in controls) if([item[@"label"] isEqual:name])return item[@"id"];
    return nil;
}
static id attr(id node, NSString *attribute) {
    CFTypeRef value = NULL;
    if (node)
        AXUIElementCopyAttributeValue((__bridge AXUIElementRef)node, (__bridge CFStringRef)attribute, &value);
    return CFBridgingRelease(value);
}
static id find(id node, NSString *role, NSString *label, int depth) {
    if (!node || depth > 22)
        return nil;
    if ([attr(node, @"AXRole") isEqual:role] &&
        (!label || [attr(node, @"AXTitle") isEqual:label] || [attr(node, @"AXDescription") isEqual:label] ||
         [attr(node, @"AXValue") isEqual:label]))
        return node;
    for (id child in attr(node, @"AXChildren")) {
        id match = find(child, role, label, depth + 1);
        if (match)
            return match;
    }
    return nil;
}
static id testWindow(id app, NSString *marker) {
    for (id window in attr(app, @"AXWindows"))
        if ([attr(window, @"AXTitle") containsString:marker])
            return window;
    return nil;
}
static void terminateTest(NSRunningApplication *browser) {
    if (!browser || browser.terminated)
        return;
    [browser terminate];
    for (int i = 0; i < 40 && !browser.terminated; i++)
        waitFor(.05);
    if (!browser.terminated)
        [browser forceTerminate];
}

int main(int argc, char **argv) {
    @autoreleasepool {
        setbuf(stdout, NULL);
        if (argc != 3)
            return 2;
        [NSApplication sharedApplication];
        [NSApp setActivationPolicy:NSApplicationActivationPolicyAccessory];
        if (!AXIsProcessTrusted() || !CGPreflightScreenCaptureAccess()) {
            puts("SKIP 当前进程缺少辅助功能或窗口捕获权限");
            return 2;
        }
        NSString *work = @(argv[1]),
                 *marker = [@"Echo Session Lab " stringByAppendingString:NSUUID.UUID.UUIDString];
        NSString *file = [work stringByAppendingPathComponent:@"test.html"];
        NSString *html = [NSString stringWithContentsOfFile:@"tools/session/chrome-test.html"
                                                   encoding:NSUTF8StringEncoding
                                                      error:nil];
        if (![[html stringByReplacingOccurrencesOfString:@"Echo Session Lab"
                                              withString:marker] writeToFile:file
                                                                  atomically:YES
                                                                    encoding:NSUTF8StringEncoding
                                                                       error:nil])
            return 2;
        NSURL *chrome = [NSURL fileURLWithPath:@"/Applications/Google Chrome.app"];
        NSWorkspaceOpenConfiguration *cfg = [NSWorkspaceOpenConfiguration configuration];
        cfg.createsNewApplicationInstance = YES;
        cfg.activates = NO;
        cfg.arguments = @[
            [@"--user-data-dir=" stringByAppendingString:[work stringByAppendingPathComponent:@"profile"]],
            @"--no-first-run", @"--no-default-browser-check", @"--disable-background-networking",
            @"--disable-sync", @"--disable-extensions", @"--force-renderer-accessibility",
            @"--window-size=810,560",
            [@"--app=" stringByAppendingString:[NSURL fileURLWithPath:file].absoluteString]
        ];
        NSArray *previous =
            [NSRunningApplication runningApplicationsWithBundleIdentifier:@"com.google.Chrome"];
        NSRunningApplication *initial = NSWorkspace.sharedWorkspace.frontmostApplication;
        __block NSRunningApplication *browser = nil;
        __block BOOL ready = NO;
        void *movie = NULL;
        int rc = 1;
        @try {
            [NSWorkspace.sharedWorkspace openApplicationAtURL:chrome
                                                configuration:cfg
                                            completionHandler:^(NSRunningApplication *app, NSError *error) {
                                              if (app && ![previous containsObject:app] &&
                                                  [app.bundleIdentifier isEqual:@"com.google.Chrome"])
                                                  browser = app;
                                              ready = YES;
                                            }];
            double end = now() + 12;
            BOOL launchChanged = NO;
            while (!ready && now() < end) {
                waitFor(.03);
                if (front() != initial.processIdentifier)
                    launchChanged = YES;
            }
            check(browser != nil, @"无法启动单独的 Chrome 实例");
            pid_t pid = browser.processIdentifier;
            id app = CFBridgingRelease(AXUIElementCreateApplication(pid));
            id win = nil, web = nil, field = nil, button = nil;
            end = now() + 12;
            while (now() < end && (!field || !button)) {
                waitFor(.1);
                if (front() != initial.processIdentifier)
                    launchChanged = YES;
                win = testWindow(app, marker);
                web = find(win, @"AXWebArea", nil, 0);
                field = find(web, @"AXTextField", @"Echo Test Input", 0);
                button = find(web, @"AXButton", @"提交测试", 0);
            }
            printf("test window=%d web=%d input=%d button=%d\n", !!win, !!web, !!field, !!button);
            check(field && button, @"未找到独立测试页控件");
            NSNumber *wid = nil;
            end = now() + 4;
            do {
                NSDictionary *list = capture(2, 0);
                if (list[@"system"]) {
                    puts("screen recording permission unavailable");
                    break;
                }
                for (NSDictionary *item in list[@"items"]) {
                    if ([item[@"title"] containsString:marker])
                        wid = item[@"id"];
                }
                if (!wid)
                    waitFor(.2);
            } while (!wid && now() < end);
            check(wid != nil, @"未找到独立测试窗口");
            NSArray *info = CFBridgingRelease(
                CGWindowListCopyWindowInfo(kCGWindowListOptionIncludingWindow, wid.unsignedIntValue));
            check([info.firstObject[(__bridge NSString *)kCGWindowOwnerPID] intValue] == pid,
                  @"窗口所属进程不符");
            NSDictionary *selected = capture(4, wid.unsignedIntValue);
            check([selected[@"selected"] boolValue], @"窗口捕获失败");
            NSDictionary *state;
            end = now() + 8;
            do {
                waitFor(.08);
                state = capture(5, 0);
            } while (![state[@"live"] boolValue] && now() < end);
            check([state[@"live"] boolValue] && [state[@"title"] containsString:marker],
                  @"未收到对应窗口画面");
            uint64_t stream = [[state[@"origin"] componentsSeparatedByString:@":"].lastObject longLongValue];
            printf("startup frontChanged=%d\n", launchChanged);
            if (front() == pid) {
                puts("Chrome activated during launch, restoring previous app before testing");
                [initial activateWithOptions:0];
                waitFor(.5);
            }
            check(front() != pid, @"测试窗口仍在前台");
            pid_t foreground = front();
            check(foreground > 0 && foreground != pid, @"测试窗口不在后台");
            id host = CFBridgingRelease(AXUIElementCreateApplication(foreground));
            id focused = attr(host, @"AXFocusedUIElement");
            int focusChanges = 0;
            NSPoint cursor = NSEvent.mouseLocation;
            int moved = 0, switched = 0, active = 0, frames = 0;
            NSData *last = capture(6, stream);
            check(last.length > 100, @"初始帧无效");
            movie = echo_movie_create(argv[2]);
            check(movie != NULL, @"MP4 创建失败");
            check(echo_movie_append(movie, last.bytes, last.length, 0) == 1, @"首帧写入失败");
            NSDictionary *scan=control(stream,@{@"action":@"inspect"});
            check(!scan[@"error"],scan[@"error"]);
            NSArray *list=scan[@"controls"];
            NSString *inputID=identifier(list,@"Echo Test Input"),*buttonID=identifier(list,@"提交测试");
            check(inputID&&buttonID,@"新接口未识别控件");
            check(control(stream,@{@"action":@"click",@"id":inputID})[@"error"]!=nil,@"不允许改变控件动作");
            check(control(stream+1,@{@"action":@"click",@"id":buttonID})[@"error"]!=nil,@"错误窗口未被拒绝");
            double started = now();
            for (int round = 1; round <= 5; round++) {
                NSString *value = [NSString stringWithFormat:@"Echo %d", round];
                check(testWindow(app, marker) != nil && !browser.terminated && front() != pid,
                      @"当前目标丢失或已在前台");
                NSDictionary *filled=control(stream,@{@"action":@"fill",@"id":inputID,@"value":value});
                check([filled[@"ok"] boolValue],filled[@"error"]);
                for(int trial=0;trial<12 && ![attr(field,@"AXValue") isEqual:value];trial++)waitFor(.04);
                check([attr(field,@"AXValue") isEqual:value],@"后台填写结果未确认");
                NSDictionary *clicked=control(stream,@{@"action":@"click",@"id":buttonID});
                check([clicked[@"ok"] boolValue],clicked[@"error"]);
                NSString *expected = [@"收到 " stringByAppendingString:value];
                BOOL confirmed = NO;
                NSData *frame = nil;
                for (int i = 0; i < 12; i++) {
                    waitFor(.065);
                    if (front() != foreground)
                        switched++;
                    if (front() == pid)
                        active++;
                    if (focused && ![focused isEqual:attr(host, @"AXFocusedUIElement")])
                        focusChanges++;
                    if (!NSEqualPoints(cursor, NSEvent.mouseLocation))
                        moved++;
                    if (!confirmed)
                        confirmed = find(web, @"AXStaticText", expected, 0) != nil;
                    if (i % 2 == 1) {
                        check(testWindow(app, marker) != nil, @"窗口已切换");
                        frame = capture(6, stream);
                        check(frame.length > 100, @"窗口帧已中断");
                        int result =
                            echo_movie_append(movie, frame.bytes, frame.length, (now() - started) * 1000);
                        check(result >= 0, @"视频编码失败");
                        frames += result;
                    }
                }
                printf("round %d: input=ok click=ok response=%d newFrame=%d chromeFront=%d\n", round,
                       confirmed, ![last isEqual:frame], active);
                check(confirmed && ![last isEqual:frame], @"页面反馈或新画面缺失");
                last = frame;
            }
            control(stream,@{@"action":@"release"});
            check(control(stream,@{@"action":@"click",@"id":buttonID})[@"error"]!=nil,@"接管后仍可执行");
            double duration = now() - started;
            int saved = echo_movie_finish(movie, duration * 1000);
            movie = NULL;
            check(saved, @"MP4 保存失败");
            printf("PASS Chrome AX + Echo window capture + MP4 frames=%d duration=%.2f "
                   "cursorChangedSamples=%d frontChangedSamples=%d chromeFrontSamples=%d\n",
                   frames + 1, duration, moved, switched, active);
            printf("focused element available=%d changes=%d\n", !!focused, focusChanges);
            rc = active ? 3 : 0;
        } @catch (NSException *err) {
            printf("FAIL %s\n", err.reason.UTF8String);
        } @finally {
            if (movie)
                echo_movie_finish(movie, 0);
            echo_window_call(0, 0, NULL, NULL);
            waitFor(.2);
            terminateTest(browser);
        }
        return rc;
    }
}
