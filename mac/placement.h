static CGDirectDisplayID deskID;
static CGDirectDisplayID previousMain;
static dispatch_source_t shutdownSource;
static CGVirtualDisplay *display;
static void place(void) {
    CGDirectDisplayID ids[64]; uint32_t count = 0;
    if (CGGetActiveDisplayList(64, ids, &count) || !CGDisplayIsActive(deskID)) return;
    CGDirectDisplayID primary = CGMainDisplayID();
    if (primary == deskID) {
        primary = 0;
        for (uint32_t i=0; i<count; i++) {
            if (ids[i] != deskID && (!primary || ids[i] == previousMain)) primary = ids[i];
        }
    }
    if (!primary) return;
    previousMain = primary;
    CGPoint offset = CGDisplayBounds(primary).origin;
    CGRect edge = CGDisplayBounds(primary);
    for (uint32_t i=0; i<count; i++) {
        if (ids[i] == deskID) continue;
        CGRect b = CGDisplayBounds(ids[i]);
        if (CGRectGetMaxX(b) > CGRectGetMaxX(edge) ||
            (CGRectGetMaxX(b) == CGRectGetMaxX(edge) && CGRectGetMaxY(b) > CGRectGetMaxY(edge))) edge = b;
    }
    CGPoint target = CGPointMake(CGRectGetMaxX(edge)-offset.x,CGRectGetMaxY(edge)-offset.y);
    if (CGMainDisplayID()==primary && CGPointEqualToPoint(CGDisplayBounds(deskID).origin,target)) return;
    CGDisplayConfigRef config;
    if (CGBeginDisplayConfiguration(&config)) return;
    if (CGMainDisplayID()!=primary) {
        for (uint32_t i=0; i<count; i++) {
            if (ids[i]==deskID) continue;
            CGPoint p = CGDisplayBounds(ids[i]).origin;
            if (CGConfigureDisplayOrigin(config,ids[i],p.x-offset.x,p.y-offset.y)) {
                CGCancelDisplayConfiguration(config); return;
            }
        }
    }
    if (CGConfigureDisplayOrigin(config,deskID,target.x,target.y)) {
        CGCancelDisplayConfiguration(config); return;
    }
    if (CGCompleteDisplayConfiguration(config,kCGConfigureForSession)) fprintf(stderr,"화면 배치 실패\n");
}
static void changed(CGDirectDisplayID d, CGDisplayChangeSummaryFlags flags, void *context) {
    if (flags & kCGDisplayBeginConfigurationFlag) return;
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 500*NSEC_PER_MSEC),dispatch_get_main_queue(),^{ place(); });
}
static void watchDisplay(void) {
    deskID = display.displayID;
    CGDisplayRegisterReconfigurationCallback(changed,NULL);
    signal(SIGTERM,SIG_IGN);
    shutdownSource = dispatch_source_create(DISPATCH_SOURCE_TYPE_SIGNAL,SIGTERM,0,dispatch_get_main_queue());
    dispatch_source_set_event_handler(shutdownSource,^{
        if (!getenv("DESK_TEST")) {
            NSTask *task = [NSTask new];
            NSString *folder = NSBundle.mainBundle.executablePath.stringByDeletingLastPathComponent;
            task.executableURL = [NSURL fileURLWithPath:[folder stringByAppendingPathComponent:@"agent-tidy"]];
            task.arguments = @[@"--minimize"];
            NSError *error = nil;
            if ([task launchAndReturnError:&error]) [task waitUntilExit];
            else NSLog(@"최소화 실패 %@",error);
        }
        exit(0);
    });
    dispatch_resume(shutdownSource);
    place();
}
