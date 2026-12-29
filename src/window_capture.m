#import <AppKit/AppKit.h>
#import <CoreImage/CoreImage.h>
#import "native_controls.h"
#import <ScreenCaptureKit/ScreenCaptureKit.h>

// The picker, selected stream, and gallery are main-queue confined. A dedicated
// serial queue converts each new video frame, retaining only the latest JPEG.
typedef void (^Reply)(id);
typedef void (*Receive)(void *, const void *, size_t);
static NSData *jpeg(CGImageRef image) {
    if (!image) return nil;
    NSBitmapImageRep *rep = [[NSBitmapImageRep alloc] initWithCGImage:image];
    return [rep representationUsingType:NSBitmapImageFileTypeJPEG
                            properties:@{NSImageCompressionFactor:@0.83}];
}

API_AVAILABLE(macos(14.0))
static SCStreamConfiguration *settings(SCContentFilter *filter, CGFloat width, CGFloat height) {
    SCStreamConfiguration *c = [SCStreamConfiguration new];
    CGSize size = filter.contentRect.size;
    CGFloat scale = MIN(MAX(1,filter.pointPixelScale), MIN(width/MAX(size.width,1),height/MAX(size.height,1)));
    c.width = MAX(2, floor(size.width*scale/2)*2);
    c.height = MAX(2, floor(size.height*scale/2)*2);
    c.ignoreShadowsSingleWindow = YES;
    c.scalesToFit = YES;
    c.preservesAspectRatio = YES;
    c.showsCursor = YES;
    c.capturesAudio = NO;
    c.pixelFormat = kCVPixelFormatType_32BGRA;
    c.minimumFrameInterval = CMTimeMake(1,8);
    c.queueDepth = 3;
    return c;
}

API_AVAILABLE(macos(14.0))
@interface EchoWindows : NSObject <SCContentSharingPickerObserver, SCStreamDelegate, SCStreamOutput>
@property(nonatomic,strong) SCStream *stream;
@property(nonatomic,strong) SCWindow *source;
@property(nonatomic,strong) EchoControlSession *controls;
@property(nonatomic,strong) dispatch_queue_t controlQueue;
@property(nonatomic,strong) NSData *frame;
@property(nonatomic,copy) NSString *name;
@property(nonatomic,copy) NSString *problem;
@property(nonatomic,copy) NSString *windowTitle;
@property(nonatomic) NSUInteger pickerAttempt;
@property(nonatomic,copy) Reply selection;
@property(nonatomic,strong) NSDictionary<NSNumber *,SCWindow *> *windows;
@property(nonatomic,strong) CIContext *renderer;
@property(nonatomic,strong) dispatch_queue_t queue;
@property(nonatomic) NSUInteger generation;
@property(nonatomic) NSUInteger gallery;
@property(nonatomic) BOOL selected;
@end

API_AVAILABLE(macos(14.0))
@implementation EchoWindows
- (instancetype)init {
    if ((self=[super init])) {
        _controlQueue=dispatch_queue_create("dev.echo.controls",DISPATCH_QUEUE_SERIAL);
        _queue=dispatch_queue_create("dev.echo.window.video",DISPATCH_QUEUE_SERIAL);
        _renderer=[CIContext contextWithOptions:@{kCIContextCacheIntermediates:@NO}];
    }
    return self;
}
- (void)finishPicker:(id)value {
    Reply reply=self.selection;
    self.selection=nil;
    if (reply) {
        [SCContentSharingPicker.sharedPicker removeObserver:self];
        if (!self.stream || ![value[@"selected"] boolValue]) SCContentSharingPicker.sharedPicker.active=NO;
        reply(value);
    }
}
- (void)stop:(NSString *)problem {
    self.controls.revoked=YES;
    self.controls=nil;
    self.source=nil;
    SCStream *old=self.stream;
    self.stream=nil;
    self.frame=nil;
    self.problem=problem;
    if (!self.selection) SCContentSharingPicker.sharedPicker.active=NO;
    [old stopCaptureWithCompletionHandler:nil];
}
- (void)begin:(SCContentFilter *)filter window:(SCWindow *)window reply:(Reply)reply {
    if (@available(macOS 15.2,*)) {
        if (!window) window=filter.includedWindows.firstObject;
    }
    if (filter.style!=SCShareableContentStyleWindow ||
        (window && window.owningApplication.processID==getpid())) {
        reply(@{@"error":@"请仅选择一个其他应用的窗口"});
        return;
    }
    SCStream *next=[[SCStream alloc] initWithFilter:filter configuration:settings(filter,1440,960) delegate:self];
    NSError *err=nil;
    if (![next addStreamOutput:self type:SCStreamOutputTypeScreen sampleHandlerQueue:self.queue error:&err]) {
        reply(@{@"error":err.localizedDescription?:@"无法接收窗口画面"});
        return;
    }
    [self stop:nil];
    self.generation++;
    self.selected=YES;
    self.name=window.owningApplication.applicationName?:@"应用窗口";
    self.windowTitle=window.title?:@"";
    self.stream=next;
    self.source=window;
    [next startCaptureWithCompletionHandler:^(NSError *e) {
        dispatch_async(dispatch_get_main_queue(),^{
            if (self.stream==next && e) [self stop:e.localizedDescription];
        });
    }];
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW,12*NSEC_PER_SEC),dispatch_get_main_queue(),^{
        if (self.stream==next && !self.frame) [self stop:@"未收到画面，请恢复目标窗口并重新选择"];
    });
    reply(@{@"selected":@YES});
}
- (void)pick:(Reply)reply {
    if (self.selection) {reply(@{@"error":@"请先完成上次选择"});return;}
    self.selection=reply;
    SCContentSharingPicker *picker=SCContentSharingPicker.sharedPicker;
    SCContentSharingPickerConfiguration *rules=[SCContentSharingPickerConfiguration new];
    rules.allowedPickerModes=SCContentSharingPickerModeSingleWindow;
    rules.allowsChangingSelectedContent=NO;
    if (NSBundle.mainBundle.bundleIdentifier) rules.excludedBundleIDs=@[NSBundle.mainBundle.bundleIdentifier];
    rules.excludedWindowIDs=[NSApp.windows valueForKey:@"windowNumber"];
    picker.defaultConfiguration=rules;
    [picker addObserver:self];
    picker.active=YES;
    [picker presentPickerUsingContentStyle:SCShareableContentStyleWindow];
    NSUInteger attempt=++self.pickerAttempt;
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW,90*NSEC_PER_SEC),dispatch_get_main_queue(),^{
        if (self.selection && attempt==self.pickerAttempt)
            [self finishPicker:@{@"error":@"选择已超时，请重新选择窗口"}];
    });
}
- (void)contentSharingPicker:(SCContentSharingPicker *)picker didCancelForStream:(SCStream *)stream {
    dispatch_async(dispatch_get_main_queue(),^{[self finishPicker:@{@"cancelled":@YES}];});
}
- (void)contentSharingPickerStartDidFailWithError:(NSError *)e {
    dispatch_async(dispatch_get_main_queue(),^{[self finishPicker:@{@"error":e.localizedDescription}];});
}
- (void)contentSharingPicker:(SCContentSharingPicker *)picker didUpdateWithFilter:(SCContentFilter *)filter forStream:(SCStream *)stream {
    dispatch_async(dispatch_get_main_queue(),^{
        if (!self.selection || stream) return;
        [self begin:filter window:nil reply:^(id value){[self finishPicker:value];}];
    });
}
- (void)stream:(SCStream *)stream didStopWithError:(NSError *)error {
    dispatch_async(dispatch_get_main_queue(),^{
        if (self.stream==stream) [self stop:@"目标窗口已关闭或系统已停止共享"];
    });
}
- (void)stream:(SCStream *)stream didOutputSampleBuffer:(CMSampleBufferRef)sample ofType:(SCStreamOutputType)type {
    @autoreleasepool {
        if (type!=SCStreamOutputTypeScreen || !CMSampleBufferIsValid(sample)) return;
        NSArray *attachments=(__bridge NSArray *)CMSampleBufferGetSampleAttachmentsArray(sample,NO);
        NSNumber *status=attachments.firstObject[SCStreamFrameInfoStatus];
        if (!status || status.integerValue==SCFrameStatusIdle) return;
        if (status.integerValue==SCFrameStatusStopped) {
            dispatch_async(dispatch_get_main_queue(),^{if (self.stream==stream)[self stop:@"共享已结束"];});
            return;
        }
        if (status.integerValue==SCFrameStatusSuspended || status.integerValue==SCFrameStatusBlank) {
            dispatch_async(dispatch_get_main_queue(),^{if(self.stream==stream)self.frame=nil;});
            return;
        }
        CVPixelBufferRef pixels=CMSampleBufferGetImageBuffer(sample);
        if (!pixels) return;
        CIImage *image=[CIImage imageWithCVPixelBuffer:pixels];
        CGImageRef cg=[self.renderer createCGImage:image fromRect:image.extent];
        if (!cg) return;
        NSData *bytes=jpeg(cg);
        CGImageRelease(cg);
        dispatch_async(dispatch_get_main_queue(),^{if(self.stream==stream)self.frame=bytes;});
    }
}
- (void)list:(Reply)reply {
    self.windows=nil;
    NSUInteger generation=++self.gallery;
    // Never ask for broad screen access just to display the chooser.
    if (!CGPreflightScreenCaptureAccess()) {reply(@{@"system":@YES});return;}
    [SCShareableContent getShareableContentExcludingDesktopWindows:YES onScreenWindowsOnly:YES
        completionHandler:^(SCShareableContent *content,NSError *e) {
        dispatch_async(dispatch_get_main_queue(),^{
            if (e || self.gallery!=generation) {reply(@{@"system":@YES});return;}
            NSMutableArray *items=[NSMutableArray array];
            NSMutableDictionary *windows=[NSMutableDictionary dictionary];
            for (SCWindow *w in content.windows) {
                SCRunningApplication *app=w.owningApplication;
                if (!app || app.processID==getpid() || w.windowLayer!=0 || !w.onScreen ||
                    w.frame.size.width<100 || w.frame.size.height<70) continue;
                NSNumber *key=@(w.windowID);
                windows[key]=w;
                [items addObject:@{@"id":key,@"app":app.applicationName?:@"应用窗口",@"title":w.title?:@""}];
            }
            self.windows=windows;
            reply(@{@"items":items});
        });
    }];
}
- (void)handle:(int)op key:(uint64_t)key reply:(Reply)reply {
    if (op==0) {
        ++self.gallery;
        self.windows=nil;
        self.selected=NO;
        [self finishPicker:@{@"cancelled":@YES}];
        [self stop:nil];
        reply(@{});
    } else if (op==1) [self pick:reply];
    else if (op==2) [self list:reply];
    else if (op==3 || op==4) {
        SCWindow *w=self.windows[@(key)];
        if (!w){reply(@{@"error":@"窗口已不可用，请刷新列表"});return;}
        SCContentFilter *f=[[SCContentFilter alloc] initWithDesktopIndependentWindow:w];
        if (op==3) {
            [SCScreenshotManager captureImageWithFilter:f configuration:settings(f,336,200)
                completionHandler:^(CGImageRef image,NSError *err) {
                NSData *data=err?nil:jpeg(image);
                reply(@{@"image":[data base64EncodedStringWithOptions:0]?:@""});
            }];
        } else [self begin:f window:w reply:reply];
    } else if (op==5) {
        if (!self.selected){reply(@{});return;}
        reply(@{@"desktop":@YES,@"origin":[NSString stringWithFormat:@"window:%lu",(unsigned long)self.generation],
            @"name":self.name,@"title":self.windowTitle,@"live":@(self.frame!=nil),@"ended":@(self.stream==nil),
            @"message":self.problem?:@"正在连接窗口，请保持目标窗口可见"});
    } else if (op==6) reply(key==self.generation&&self.frame?self.frame:[NSData data]);
    else if (op==7) {[self stop:@"共享已结束"];reply(@{});}
    else if (op==8) {++self.gallery;self.windows=nil;reply(@{});}
    else if (op==9) {
        [self finishPicker:@{@"cancelled":@YES}];
        reply(@{});
    }
    else reply(@{@"error":@"未知请求"});
}
@end

static EchoWindows *echoWindows API_AVAILABLE(macos(14.0));
void echo_control_call(uint64_t key,const char *input,void *context,Receive receive) {
    NSData *bytes=[NSData dataWithBytes:input length:strlen(input)];
    NSDictionary *args=[NSJSONSerialization JSONObjectWithData:bytes options:0 error:nil];
    Reply send=^(NSDictionary *value){
        NSData *out=[NSJSONSerialization dataWithJSONObject:value options:0 error:nil];
        receive(context,out.bytes,out.length);
    };
    dispatch_async(dispatch_get_main_queue(),^{
        if (@available(macOS 14.0,*)) {
            EchoWindows *w=echoWindows;
            if (!w || key!=w.generation) {send(@{@"error":@"窗口已切换"});return;}
            BOOL inspect=[args[@"action"] isEqual:@"inspect"];
            if(inspect || [args[@"action"] isEqual:@"release"]){
                w.controls.revoked=YES;
                w.controls=nil;
                if(!inspect){send(@{@"ok":@YES});return;}
            }
            if(!w.frame || !w.stream || !w.source){send(@{@"error":@"请从窗口列表选择一个可见窗口"});return;}
            if(inspect){
                w.controls=[EchoControlSession new];
                w.controls.pid=w.source.owningApplication.processID;
                w.controls.wid=w.source.windowID;
                w.controls.title=w.windowTitle;
                NSString *bundle=w.source.owningApplication.bundleIdentifier;
                w.controls.browser=[bundle hasPrefix:@"com.google.Chrome"] || [bundle hasPrefix:@"com.apple.Safari"]
                    || [bundle hasPrefix:@"com.microsoft.edgemac"] || [bundle hasPrefix:@"org.mozilla.firefox"];
            }
            EchoControlSession *session=w.controls;
            if(!session){send(@{@"error":@"请先检查控件"});return;}
            dispatch_async(w.controlQueue,^{
                NSDictionary *result=inspect?[session inspect]:[session perform:args];
                dispatch_async(dispatch_get_main_queue(),^{
                    send(session.revoked?@{@"error":@"窗口已断开"}:result);
                });
            });
        } else send(@{@"error":@"需要 macOS 14 或更高版本"});
    });
}

void echo_window_call(int op, uint64_t key, void *context, Receive receive) {
    dispatch_async(dispatch_get_main_queue(),^{
        if (@available(macOS 14.0,*)) {
            EchoWindows *windows=echoWindows;
            if (!windows && op==0 && !receive) return;
            if (!windows) windows=echoWindows=[EchoWindows new];
            [windows handle:op key:key reply:^(id value){
                if (!receive) return;
                NSData *bytes=[value isKindOfClass:NSData.class]?value:
                    [NSJSONSerialization dataWithJSONObject:value options:0 error:nil];
                receive(context,bytes.bytes,bytes.length);
            }];
        } else if (receive) receive(context,NULL,0);
    });
}
