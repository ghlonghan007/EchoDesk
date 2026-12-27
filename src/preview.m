#import <WebKit/WebKit.h>

// Render only Echo's own WKWebView. No desktop, microphone or other windows.
typedef void (*FrameCallback)(void *, const void *, size_t);
void echo_frame(void *view, void *context, FrameCallback callback) {
    WKWebView *browser = (__bridge WKWebView *)view;
    WKSnapshotConfiguration *config = [WKSnapshotConfiguration new];
    config.snapshotWidth = @(MIN(620, browser.bounds.size.width));
    config.afterScreenUpdates = NO;
    [browser takeSnapshotWithConfiguration:config completionHandler:^(NSImage *image, NSError *error) {
        CGImageRef pixels = [image CGImageForProposedRect:NULL context:nil hints:nil];
        if (!pixels || error) {
            callback(context, NULL, 0);
            return;
        }
        CGImageRetain(pixels);
        dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
            @autoreleasepool {
                NSBitmapImageRep *bitmap = [[NSBitmapImageRep alloc] initWithCGImage:pixels];
                CGImageRelease(pixels);
                NSData *data = [bitmap representationUsingType:NSBitmapImageFileTypeJPEG
                    properties:@{NSImageCompressionFactor: @0.83}];
                callback(context, data.bytes, data.length);
            }
        });
    }];
}
