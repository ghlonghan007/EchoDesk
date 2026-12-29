// Included by window_capture.m. AX references are scoped to one inspected stream.
// Only the worker queue reads the registry. The main queue invalidates it on stop.
#import <ApplicationServices/ApplicationServices.h>

static id echoAX(id object, NSString *key) {
    CFTypeRef value = NULL;
    if (object)
        AXUIElementCopyAttributeValue((__bridge AXUIElementRef)object, (__bridge CFStringRef)key, &value);
    return CFBridgingRelease(value);
}

static NSString *echoName(id element) {
    for (NSString *key in @[ @"AXTitle", @"AXDescription", @"AXPlaceholderValue" ]) {
        id value = echoAX(element, key);
        if (![value isKindOfClass:NSString.class])
            continue;
        NSString *name =
            [value stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet];
        if (!name.length)
            continue;
        if (name.length > 80 ||
            [name rangeOfCharacterFromSet:NSCharacterSet.controlCharacterSet].location != NSNotFound)
            return nil;
        return name;
    }
    return nil;
}

// Match both APIs without relying on private AX window-number APIs.
static id echoMatchWindow(CGWindowID wid, pid_t pid, NSString *title) {
    if (!wid || pid <= 0 || title.length == 0 || !AXIsProcessTrusted())
        return nil;
    NSArray *info = CFBridgingRelease(CGWindowListCopyWindowInfo(kCGWindowListOptionIncludingWindow, wid));
    NSDictionary *cg = info.firstObject;
    CGRect bounds;
    if ([cg[(__bridge NSString *)kCGWindowOwnerPID] intValue] != pid ||
        ![cg[(__bridge NSString *)kCGWindowName] isEqual:title] ||
        ![cg[(__bridge NSString *)kCGWindowIsOnscreen] boolValue] ||
        !CGRectMakeWithDictionaryRepresentation(
            (__bridge CFDictionaryRef)cg[(__bridge NSString *)kCGWindowBounds], &bounds))
        return nil;
    id app = CFBridgingRelease(AXUIElementCreateApplication(pid));
    AXUIElementSetMessagingTimeout((__bridge AXUIElementRef)app, .35);
    id match = nil;
    for (id window in echoAX(app, @"AXWindows")) {
        if (![echoAX(window, @"AXTitle") isEqual:title])
            continue;
        CGPoint position;
        CGSize size;
        id p = echoAX(window, @"AXPosition"), s = echoAX(window, @"AXSize");
        if (!p || !s || !AXValueGetValue((__bridge AXValueRef)p, kAXValueCGPointType, &position) ||
            !AXValueGetValue((__bridge AXValueRef)s, kAXValueCGSizeType, &size))
            continue;
        if (fabs(bounds.origin.x - position.x) > 2 || fabs(bounds.origin.y - position.y) > 2 ||
            fabs(bounds.size.width - size.width) > 2 || fabs(bounds.size.height - size.height) > 2)
            continue;
        if (match)
            return nil;
        match = window;
    }
    return match;
}

static NSString *echoAction(id element, NSString *role, NSString *name) {
    if (!name || ![echoAX(element, @"AXEnabled") boolValue])
        return nil;
    NSString *subrole = echoAX(element, @"AXSubrole");
    if ([role isEqual:@"AXButton"]) {
        if (subrole.length && ![subrole isEqual:@"AXUnknown"])
            return nil;
        CFArrayRef actions = NULL;
        AXUIElementCopyActionNames((__bridge AXUIElementRef)element, &actions);
        return [CFBridgingRelease(actions) containsObject:@"AXPress"] ? @"click" : nil;
    }
    if (![role isEqual:@"AXTextField"] && ![role isEqual:@"AXTextArea"])
        return nil;
    if ([subrole isEqual:@"AXSecureTextField"] || [echoAX(element, @"AXProtectedContent") boolValue] ||
        [name rangeOfString:@"password|passcode|secret|token|otp|credit card|密码|验证码|密钥|口令|银行卡"
                    options:NSRegularExpressionSearch | NSCaseInsensitiveSearch]
                .location != NSNotFound)
        return nil;
    Boolean writable = false;
    AXUIElementIsAttributeSettable((__bridge AXUIElementRef)element, kAXValueAttribute, &writable);
    return writable ? @"fill" : nil;
}

@interface EchoControlSession : NSObject
@property(atomic) BOOL revoked;
@property(nonatomic) pid_t pid;
@property(nonatomic) CGWindowID wid;
@property(nonatomic, copy) NSString *title;
@property(nonatomic, strong) id window;
@property(nonatomic, strong) NSMutableDictionary *entries;
@property(nonatomic) BOOL browser;
- (NSDictionary *)inspect;
- (NSDictionary *)perform:(NSDictionary *)args;
@end

@implementation EchoControlSession
- (NSDictionary *)inspect {
    if (!AXIsProcessTrusted())
        return @{@"error" : @"请在「系统设置 → 隐私与安全性 → 辅助功能」允许 Echo，然后重试。"};
    self.window = echoMatchWindow(self.wid, self.pid, self.title);
    if (!self.window)
        return @{@"error" : @"无法唯一匹配共享窗口。请保持窗口可见，使用窗口列表重新选择。"};
    self.entries = [NSMutableDictionary dictionary];
    NSMutableArray *result = [NSMutableArray array];
    NSMutableArray *queue = [NSMutableArray arrayWithObject:@[ self.window, @NO ]];
    double until = NSProcessInfo.processInfo.systemUptime + 4;
    for (NSUInteger i = 0; i < queue.count && result.count < 80 && !self.revoked; i++) {
        if (NSProcessInfo.processInfo.systemUptime > until)
            break;
        id node = queue[i][0];
        NSString *role = echoAX(node, @"AXRole");
        BOOL content = [queue[i][1] boolValue] || [role isEqual:@"AXWebArea"];
        if ((!self.browser || content) &&
            ([role isEqual:@"AXButton"] || [role isEqual:@"AXTextField"] || [role isEqual:@"AXTextArea"])) {
            NSString *name = echoName(node);
            NSString *op = echoAction(node, role, name);
            if (op) {
                NSString *key = NSUUID.UUID.UUIDString;
                NSDictionary *item = @{@"id" : key, @"label" : name, @"action" : op};
                self.entries[key] = @[ node, item, role ];
                [result addObject:item];
            }
        }
        if (queue.count >= 1400)
            continue;
        for (id child in echoAX(node, @"AXChildren")) {
            [queue addObject:@[ child, @(content) ]];
            if (queue.count >= 1400)
                break;
        }
    }
    if (self.revoked)
        return @{@"error" : @"窗口已断开"};
    return @{@"controls" : result};
}
- (NSDictionary *)perform:(NSDictionary *)args {
    NSDictionary *rejected = @{@"error" : @"控件或窗口已变化，请重新检查并授权。"};
    if (![args[@"id"] isKindOfClass:NSString.class])
        return rejected;
    NSArray *entry = self.entries[args[@"id"]];
    if (!entry || self.revoked)
        return rejected;
    id element = entry[0];
    NSDictionary *expected = entry[1];
    NSString *role = echoAX(element, @"AXRole"), *name = echoName(element);
    NSString *op = echoAction(element, role, name);
    if (![op isEqual:args[@"action"]] || ![op isEqual:expected[@"action"]] ||
        ![name isEqual:expected[@"label"]] || ![role isEqual:entry[2]] ||
        ![self.window isEqual:echoAX(element, @"AXWindow")] ||
        ![self.window isEqual:echoMatchWindow(self.wid, self.pid, self.title)] || self.revoked)
        return rejected;
    AXError status;
    if ([op isEqual:@"click"]) {
        status = AXUIElementPerformAction((__bridge AXUIElementRef)element, kAXPressAction);
    } else {
        NSString *value = args[@"value"];
        if (![value isKindOfClass:NSString.class] || value.length > 1024 ||
            [value rangeOfCharacterFromSet:NSCharacterSet.controlCharacterSet].location != NSNotFound)
            return @{@"error" : @"请输入单行文本（最多 1024 字）"};
        status = AXUIElementSetAttributeValue((__bridge AXUIElementRef)element, kAXValueAttribute,
                                              (__bridge CFStringRef)value);
    }
    if (status != kAXErrorSuccess)
        return @{@"error" : @"应用未确认操作，请核对结果，避免重复提交。"};
    return @{@"ok" : @YES};
}
@end
