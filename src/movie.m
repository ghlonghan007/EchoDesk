#import <AVFoundation/AVFoundation.h>
#import <ImageIO/ImageIO.h>

// Each writer is owned by a single Rust recording session, serialized by its mutex.
@interface EchoMovie : NSObject
@property(strong) AVAssetWriter *writer;
@property(strong) AVAssetWriterInput *input;
@property(strong) AVAssetWriterInputPixelBufferAdaptor *adaptor;
@end
@implementation EchoMovie
@end

void *echo_movie_create(const char *file) {
    @autoreleasepool {
        NSURL *url = [NSURL fileURLWithPath:[NSString stringWithUTF8String:file]];
        EchoMovie *movie = [EchoMovie new];
        movie.writer = [AVAssetWriter assetWriterWithURL:url fileType:AVFileTypeMPEG4 error:NULL];
        NSDictionary *settings = @{AVVideoCodecKey:AVVideoCodecTypeH264,
                                   AVVideoWidthKey:@1280, AVVideoHeightKey:@800};
        movie.input = [AVAssetWriterInput assetWriterInputWithMediaType:AVMediaTypeVideo outputSettings:settings];
        movie.input.expectsMediaDataInRealTime = YES;
        NSDictionary *attrs = @{(id)kCVPixelBufferPixelFormatTypeKey:@(kCVPixelFormatType_32BGRA),
                                (id)kCVPixelBufferWidthKey:@1280, (id)kCVPixelBufferHeightKey:@800,
                                (id)kCVPixelBufferCGBitmapContextCompatibilityKey:@YES};
        movie.adaptor = [AVAssetWriterInputPixelBufferAdaptor
            assetWriterInputPixelBufferAdaptorWithAssetWriterInput:movie.input sourcePixelBufferAttributes:attrs];
        if (![movie.writer canAddInput:movie.input]) return NULL;
        [movie.writer addInput:movie.input];
        if (![movie.writer startWriting]) return NULL;
        [movie.writer startSessionAtSourceTime:kCMTimeZero];
        return (__bridge_retained void *)movie;
    }
}

int echo_movie_append(void *ctx, const unsigned char *bytes, size_t size, int64_t ms) {
    @autoreleasepool {
        EchoMovie *movie = (__bridge EchoMovie *)ctx;
        if (movie.writer.status != AVAssetWriterStatusWriting) return -1;
        if (!movie.input.readyForMoreMediaData) return 0;
        NSData *data = [NSData dataWithBytesNoCopy:(void *)bytes length:size freeWhenDone:NO];
        CGImageSourceRef src = CGImageSourceCreateWithData((__bridge CFDataRef)data, NULL);
        if (!src) return -1;
        CGImageRef image = CGImageSourceCreateThumbnailAtIndex(src, 0, (__bridge CFDictionaryRef)@{
            (id)kCGImageSourceCreateThumbnailFromImageAlways:@YES,
            (id)kCGImageSourceThumbnailMaxPixelSize:@1280
        });
        CFRelease(src);
        if (!image) return -1;
        CVPixelBufferRef buffer = NULL;
        int result = -1;
        if (movie.adaptor.pixelBufferPool &&
            CVPixelBufferPoolCreatePixelBuffer(NULL, movie.adaptor.pixelBufferPool, &buffer)==kCVReturnSuccess) {
            CVPixelBufferLockBaseAddress(buffer, 0);
            CGColorSpaceRef color = CGColorSpaceCreateDeviceRGB();
            CGContextRef canvas = CGBitmapContextCreate(CVPixelBufferGetBaseAddress(buffer),1280,800,8,
                CVPixelBufferGetBytesPerRow(buffer),color,kCGBitmapByteOrder32Little | kCGImageAlphaPremultipliedFirst);
            CGColorSpaceRelease(color);
            if (canvas) {
                CGFloat w = CGImageGetWidth(image), h = CGImageGetHeight(image);
                CGFloat scale = MIN(1280/w,800/h);
                CGContextSetRGBFillColor(canvas,.08,.09,.1,1);
                CGContextFillRect(canvas,CGRectMake(0,0,1280,800));
                CGContextDrawImage(canvas,CGRectMake((1280-w*scale)/2,(800-h*scale)/2,w*scale,h*scale),image);
                CGContextRelease(canvas);
            }
            CVPixelBufferUnlockBaseAddress(buffer,0);
            if (canvas && [movie.adaptor appendPixelBuffer:buffer withPresentationTime:CMTimeMake(ms,1000)]) result=1;
            CVPixelBufferRelease(buffer);
        }
        CGImageRelease(image);
        return result;
    }
}

int echo_movie_finish(void *ctx, int64_t ms) {
    @autoreleasepool {
        EchoMovie *movie = (__bridge_transfer EchoMovie *)ctx;
        if (movie.writer.status != AVAssetWriterStatusWriting) return 0;
        if (!ms) { [movie.writer cancelWriting]; return 0; }
        [movie.writer endSessionAtSourceTime:CMTimeMake(ms,1000)];
        [movie.input markAsFinished];
        dispatch_semaphore_t done = dispatch_semaphore_create(0);
        [movie.writer finishWritingWithCompletionHandler:^{dispatch_semaphore_signal(done);}];
        if (dispatch_semaphore_wait(done,dispatch_time(DISPATCH_TIME_NOW,10*NSEC_PER_SEC))) return 0;
        return movie.writer.status == AVAssetWriterStatusCompleted;
    }
}
