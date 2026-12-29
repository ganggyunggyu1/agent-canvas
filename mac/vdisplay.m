// 에이전트 전용 화면. 실제 모니터 없이 macOS에 화면 하나를 더 만든다. 이 프로그램이 꺼지면 화면도 사라지고 창은 원래 화면으로 돌아온다.
// 쓰는 법: vdisplay [가로] [세로] [이름]
#import <Cocoa/Cocoa.h>
#import <objc/message.h>
@interface CGVirtualDisplayDescriptor : NSObject
@property(retain) dispatch_queue_t queue; @property(retain) NSString *name;
@property unsigned int maxPixelsWide, maxPixelsHigh, vendorID, productID, serialNum;
@property CGSize sizeInMillimeters; @property CGPoint redPrimary, greenPrimary, bluePrimary, whitePoint;
@property(copy) void (^terminationHandler)(id, id);
@end
@interface CGVirtualDisplayMode : NSObject
- (instancetype)initWithWidth:(unsigned)w height:(unsigned)h refreshRate:(double)r;
@end
@interface CGVirtualDisplaySettings : NSObject
@property(retain) NSArray *modes; @property unsigned int hiDPI;
@end
@interface CGVirtualDisplay : NSObject
- (instancetype)initWithDescriptor:(CGVirtualDisplayDescriptor *)d;
- (BOOL)applySettings:(CGVirtualDisplaySettings *)s; @property(readonly) unsigned int displayID;
@end
#import "placement.h"
int main(int argc, const char **argv) { @autoreleasepool {
  unsigned w = argc > 1 ? atoi(argv[1]) : 2560, h = argc > 2 ? atoi(argv[2]) : 1440;
  NSString *name = argc > 3 ? @(argv[3]) : @"Agent Desk";
  CGVirtualDisplayDescriptor *d = [NSClassFromString(@"CGVirtualDisplayDescriptor") new];
  d.queue = dispatch_get_main_queue(); d.name = name; d.maxPixelsWide = w; d.maxPixelsHigh = h;
  d.sizeInMillimeters = CGSizeMake(w * 0.25, h * 0.25); d.vendorID = 0x3456; d.productID = 0x1229; d.serialNum = 1;
  d.redPrimary = CGPointMake(0.640, 0.330); d.greenPrimary = CGPointMake(0.300, 0.600); d.bluePrimary = CGPointMake(0.150, 0.060); d.whitePoint = CGPointMake(0.3127, 0.3290);
  d.terminationHandler = ^(id a, id b) { exit(3); };
  previousMain = CGMainDisplayID(); display = [[NSClassFromString(@"CGVirtualDisplay") alloc] initWithDescriptor:d];
  if (!display) { fprintf(stderr, "화면을 못 만들었어요\n"); return 1; }
  CGVirtualDisplaySettings *s = [NSClassFromString(@"CGVirtualDisplaySettings") new]; s.hiDPI = 0;
  s.modes = @[[[NSClassFromString(@"CGVirtualDisplayMode") alloc] initWithWidth:w height:h refreshRate:30]];
  if (![display applySettings:s]) { fprintf(stderr, "설정을 못 넣었어요\n"); return 2; }
  usleep(800000); watchDisplay(); CGRect b = CGDisplayBounds(display.displayID);
  printf("%u %.0f %.0f %.0f %.0f\n", display.displayID, b.origin.x, b.origin.y, b.size.width, b.size.height); fflush(stdout);
  [[NSRunLoop mainRunLoop] run];
} return 0; }
