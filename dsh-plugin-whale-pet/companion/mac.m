#import <Cocoa/Cocoa.h>
#import <WebKit/WebKit.h>
#import <CoreGraphics/CoreGraphics.h>

static NSDictionary *readJSON(NSString *path) {
    NSData *data = [NSData dataWithContentsOfFile:path];
    id value = data ? [NSJSONSerialization JSONObjectWithData:data options:0 error:nil] : nil;
    return [value isKindOfClass:NSDictionary.class] ? value : nil;
}

static NSScreen *screenAt(NSPoint point) {
    for (NSScreen *screen in NSScreen.screens)
        if (NSPointInRect(point, screen.frame)) return screen;
    return NSScreen.screens.firstObject;
}

static NSPoint clampOrigin(NSPoint point, NSScreen *screen, NSSize size, CGFloat bottomInset) {
    NSRect area = screen.visibleFrame;
    return NSMakePoint(MAX(NSMinX(area), MIN(point.x, NSMaxX(area) - size.width)),
                       MAX(NSMinY(area) - bottomInset, MIN(point.y, NSMaxY(area) - size.height)));
}

// Quartz reports window rectangles in global display coordinates. Read only
// layer, size and owner PID; this does not capture pixels or inspect titles.
static BOOL displayIsCovered(NSScreen *screen) {
    CGDirectDisplayID display = [screen.deviceDescription[@"NSScreenNumber"] unsignedIntValue];
    CGRect target = CGDisplayBounds(display);
    NSArray *windows = CFBridgingRelease(CGWindowListCopyWindowInfo(
        kCGWindowListOptionOnScreenOnly | kCGWindowListExcludeDesktopElements, kCGNullWindowID));
    CGFloat leftEnd = CGRectGetMinX(target), rightStart = CGRectGetMaxX(target);
    for (NSDictionary *w in windows) {
        if ([w[(id)kCGWindowLayer] integerValue] != kCGNormalWindowLevel ||
            [w[(id)kCGWindowOwnerPID] intValue] == NSProcessInfo.processInfo.processIdentifier ||
            [w[(id)kCGWindowAlpha] doubleValue] == 0) continue;
        CGRect r;
        if (!CGRectMakeWithDictionaryRepresentation((__bridge CFDictionaryRef)w[(id)kCGWindowBounds], &r)) continue;
        if (fabs(CGRectGetMinY(r)-CGRectGetMinY(target)) > 1 ||
            fabs(CGRectGetMaxY(r)-CGRectGetMaxY(target)) > 1) continue;
        if (fabs(CGRectGetMinX(r)-CGRectGetMinX(target)) <= 1) leftEnd = MAX(leftEnd, CGRectGetMaxX(r));
        if (fabs(CGRectGetMaxX(r)-CGRectGetMaxX(target)) <= 1) rightStart = MIN(rightStart, CGRectGetMinX(r));
    }
    // Includes the narrow separator between two native Split View windows.
    return rightStart - leftEnd <= 12;
}

@interface PetView : WKWebView
@end
@implementation PetView
- (BOOL)acceptsFirstMouse:(NSEvent *)event { return YES; }
@end

@interface Companion : NSObject <WKScriptMessageHandler, WKNavigationDelegate, NSWindowDelegate>
@property(nonatomic, strong) NSPanel *panel;
@property(nonatomic, strong) PetView *view;
@property(nonatomic, copy) NSString *directory;
@property(nonatomic, strong) NSURL *page;
@property(nonatomic, strong) NSTimer *hover;
@property(nonatomic) BOOL testingPointer;
@property(nonatomic) BOOL ready;
@property(nonatomic) BOOL petClosed;
@property(nonatomic) BOOL covered;
@property(nonatomic) BOOL pageHidden;
@property(nonatomic, copy) NSString *menuChoice;
@property(nonatomic) CGFloat bottomInset;
@property(nonatomic, copy) NSString *dockSide;
@end

@implementation Companion
- (void)start:(NSURL *)url {
    self.page = url;
    [NSNotificationCenter.defaultCenter addObserver:self selector:@selector(applicationWillTerminate:) name:NSApplicationWillTerminateNotification object:nil];
    NSSize size = NSMakeSize(266, 282);
    NSScreen *primary = NSScreen.screens.firstObject;
    NSDictionary *pos = readJSON([self.directory stringByAppendingPathComponent:@"window.json"]);
    NSPoint origin = NSMakePoint(NSMaxX(primary.visibleFrame) - size.width, NSMinY(primary.visibleFrame));
    if ([pos[@"x"] isKindOfClass:NSNumber.class] && [pos[@"y"] isKindOfClass:NSNumber.class])
        origin = NSMakePoint([pos[@"x"] doubleValue], NSMaxY(primary.frame) - [pos[@"y"] doubleValue] - size.height);
    self.bottomInset = MIN(size.height, MAX(0, [pos[@"bottomInset"] doubleValue]));
    NSScreen *screen = screenAt(NSMakePoint(origin.x + size.width/2, origin.y + (size.height+self.bottomInset)/2));
    origin = clampOrigin(origin, screen, size, self.bottomInset);
    self.panel = [[NSPanel alloc] initWithContentRect:(NSRect){origin, size}
        styleMask:NSWindowStyleMaskBorderless | NSWindowStyleMaskNonactivatingPanel
        backing:NSBackingStoreBuffered defer:NO];
    self.panel.title = @"鲸鱼娘桌面伙伴";
    self.panel.delegate = self;
    self.panel.opaque = NO;
    self.panel.backgroundColor = NSColor.clearColor;
    self.panel.hasShadow = NO;
    self.panel.hidesOnDeactivate = NO;
    self.panel.level = NSFloatingWindowLevel;
    self.panel.ignoresMouseEvents = YES;
    self.panel.acceptsMouseMovedEvents = YES;
    NSWindowCollectionBehavior behavior = NSWindowCollectionBehaviorCanJoinAllSpaces |
        NSWindowCollectionBehaviorFullScreenPrimary | NSWindowCollectionBehaviorIgnoresCycle;
    if (@available(macOS 13.0, *)) behavior |= NSWindowCollectionBehaviorPrimary;
    self.panel.collectionBehavior = behavior;

    WKWebViewConfiguration *config = [WKWebViewConfiguration new];
    config.websiteDataStore = WKWebsiteDataStore.nonPersistentDataStore;
    [config.userContentController addScriptMessageHandler:self name:@"pet"];
    self.view = [[PetView alloc] initWithFrame:(NSRect){NSZeroPoint,size} configuration:config];
    self.view.underPageBackgroundColor = NSColor.clearColor;
    // Older WebKit builds need this switch for a transparent window.
    if ([self.view respondsToSelector:NSSelectorFromString(@"setDrawsBackground:")] ||
        [self.view respondsToSelector:NSSelectorFromString(@"_setDrawsBackground:")])
        [self.view setValue:@NO forKey:@"drawsBackground"];
    self.view.navigationDelegate = self;
    self.panel.contentView = self.view;
    [self.view loadRequest:[NSURLRequest requestWithURL:url]];
    NSNotificationCenter *workspace = NSWorkspace.sharedWorkspace.notificationCenter;
    [workspace addObserver:self selector:@selector(spaceChanged:) name:NSWorkspaceActiveSpaceDidChangeNotification object:nil];
    [workspace addObserver:self selector:@selector(spaceChanged:) name:NSWorkspaceDidActivateApplicationNotification object:nil];
    [workspace addObserver:self selector:@selector(displayChanged:) name:NSWorkspaceDidWakeNotification object:nil];
    [workspace addObserver:self selector:@selector(displayChanged:) name:NSWorkspaceScreensDidWakeNotification object:nil];
    [NSNotificationCenter.defaultCenter addObserver:self selector:@selector(displayChanged:) name:NSApplicationDidChangeScreenParametersNotification object:nil];
    // An ignored window receives no mouse-moved events. Re-enter only over the
    // existing player's pixel hit mask or a button, without intercepting clicks elsewhere.
    self.hover = [NSTimer scheduledTimerWithTimeInterval:0.05 repeats:YES block:^(NSTimer *timer) {
        [self updatePointer];
    }];
    self.hover.tolerance = 0.015;
    self.hover.fireDate = NSDate.distantFuture;
}
- (void)refreshVisibility {
    if (!self.ready) return;
    NSRect frame = self.panel.frame;
    NSScreen *screen = screenAt(NSMakePoint(NSMidX(frame), NSMidY(frame) + self.bottomInset/2));
    BOOL covered = screen && displayIsCovered(screen);
    if (self.covered != covered) {
        self.covered = covered;
        puts(covered ? "covered" : "visible");
        fflush(stdout);
    }
    if (self.petClosed || !screen || covered) {
        self.hover.fireDate = NSDate.distantFuture;
        [self.panel orderOut:nil];
    } else if (!self.panel.visible) {
        [self.panel orderFrontRegardless];
        if (!self.pageHidden) {
            self.hover.fireDate = NSDate.date;
            [self updatePointer];
        }
    }
}
- (void)displayChanged:(NSNotification *)note {
    [NSObject cancelPreviousPerformRequestsWithTarget:self selector:@selector(refitDisplay) object:nil];
    [self performSelector:@selector(refitDisplay) withObject:nil afterDelay:0.25];
}
- (void)refitDisplay {
    NSRect frame = self.panel.frame;
    NSScreen *screen = screenAt(NSMakePoint(NSMidX(frame), NSMidY(frame) + self.bottomInset/2));
    if (screen && !NSIsEmptyRect(screen.visibleFrame)) {
        if ([self.dockSide isEqual:@"left"]) frame.origin.x = NSMinX(screen.visibleFrame);
        if ([self.dockSide isEqual:@"right"]) frame.origin.x = NSMaxX(screen.visibleFrame) - NSWidth(frame);
        NSPoint origin = clampOrigin(frame.origin, screen, frame.size, self.bottomInset);
        if (!NSEqualPoints(self.panel.frame.origin, origin)) [self.panel setFrameOrigin:origin];
    }
    [self spaceChanged:nil];
}
- (void)spaceChanged:(NSNotification *)note {
    [self refreshVisibility];
    // The workspace notification can precede the end of the Space animation.
    [NSObject cancelPreviousPerformRequestsWithTarget:self selector:@selector(refreshVisibility) object:nil];
    [self performSelector:@selector(refreshVisibility) withObject:nil afterDelay:0.65];
}
- (void)windowDidChangeScreen:(NSNotification *)note { [self spaceChanged:note]; }
// Writing this AppKit property repeatedly wakes the window server even when
// the pointer is stationary outside the panel.
- (void)setClickThrough:(BOOL)enabled {
    if (self.panel.ignoresMouseEvents != enabled) self.panel.ignoresMouseEvents = enabled;
}
- (void)updatePointer {
    if (self.testingPointer || !self.panel.visible || NSEvent.pressedMouseButtons) return;
    NSPoint p = NSEvent.mouseLocation;
    NSRect frame = self.panel.frame;
    if (!NSPointInRect(p, frame)) {
        [self setClickThrough:YES];
        return;
    }
    NSString *js = [NSString stringWithFormat:
        @"document.elementFromPoint(%f,%f)?.matches('canvas[role=button],button') === true", p.x-NSMinX(frame), NSMaxY(frame)-p.y];
    self.testingPointer = YES;
    [self.view evaluateJavaScript:js completionHandler:^(id value, NSError *error) {
        self.testingPointer = NO;
        if (!self.pageHidden && !NSEvent.pressedMouseButtons && NSEqualPoints(p, NSEvent.mouseLocation) &&
            NSEqualRects(frame, self.panel.frame))
            [self setClickThrough:(error || ![value boolValue])];
    }];
}
- (void)windowDidMove:(NSNotification *)note {
    [NSObject cancelPreviousPerformRequestsWithTarget:self selector:@selector(savePosition) object:nil];
    [self performSelector:@selector(savePosition) withObject:nil afterDelay:0.2];
}
- (void)applicationWillTerminate:(NSNotification *)note {
    if (self.ready) [self savePosition];
}
- (void)savePosition {
    if (!NSScreen.screens.firstObject) return;
    NSRect f = self.panel.frame;
    NSDictionary *pos = @{@"bottomInset":@(self.bottomInset), @"x":@(f.origin.x), @"y":@(NSMaxY(NSScreen.screens.firstObject.frame)-NSMaxY(f))};
    NSData *data = [NSJSONSerialization dataWithJSONObject:pos options:0 error:nil];
    [data writeToFile:[self.directory stringByAppendingPathComponent:@"window.json"] atomically:YES];
}
- (void)selectPetItem:(NSMenuItem *)item { self.menuChoice = item.representedObject; }
- (void)showPetMenu:(NSDictionary *)prefs {
    NSMenu *menu = [[NSMenu alloc] initWithTitle:@"桌面伙伴"];
    NSMenuItem *resize = [menu addItemWithTitle:@"调整大小" action:nil keyEquivalent:@""];
    NSMenu *sizes = [[NSMenu alloc] initWithTitle:resize.title];
    for (NSArray *row in @[@[@"小 · 2×", @2], @[@"标准 · 3×", @3], @[@"大 · 4×", @4]]) {
        NSMenuItem *item = [sizes addItemWithTitle:row[0] action:@selector(selectPetItem:) keyEquivalent:@""];
        item.target = self;
        item.representedObject = [NSString stringWithFormat:@"scale-%@", row[1]];
        if ([row[1] isEqual:prefs[@"scale"]]) item.state = NSControlStateValueOn;
    }
    resize.submenu = sizes;
    BOOL resting = [prefs[@"quietUntil"] doubleValue] > NSDate.date.timeIntervalSince1970 * 1000;
    for (NSArray *row in @[@[@"鲸鱼信箱",@"inbox"], @[resting ? @"结束休息" : @"安静 30 分钟",@"quiet"],
          @[[prefs[@"dock"] length] ? @"恢复显示" : @"贴边收起",@"dock"], @[@"专注模式",@"focus"],
          @[@"工作提醒气泡", @"bubbles"], @[@"互动音效", @"sound"], @[@"动作工坊",@"workshop"],
          @[@"桌宠设置",@"settings"], @[@"关闭桌面伙伴", @"close"]]) {
        BOOL close = [row[1] isEqual:@"close"];
        if (close) [menu addItem:NSMenuItem.separatorItem];
        NSMenuItem *item = [menu addItemWithTitle:row[0] action:@selector(selectPetItem:) keyEquivalent:@""];
        item.target = self;
        item.representedObject = row[1];
        if (([row[1] isEqual:@"sound"] || [row[1] isEqual:@"bubbles"] ||
            ([row[1] isEqual:@"focus"] && [prefs[@"bubbles"] boolValue])) && [prefs[row[1]] boolValue])
            item.state = NSControlStateValueOn;
    }
    self.menuChoice = nil;
    [menu popUpMenuPositioningItem:nil atLocation:NSEvent.mouseLocation inView:nil];
    NSString *choice = self.menuChoice ? [NSString stringWithFormat:@"'%@'", self.menuChoice] : @"null";
    NSString *js = [NSString stringWithFormat:@"window.dispatchEvent(new CustomEvent('whale-menu-result',{detail:%@}))", choice];
    [self.view evaluateJavaScript:js completionHandler:nil];
}
- (void)userContentController:(WKUserContentController *)controller didReceiveScriptMessage:(WKScriptMessage *)msg {
    if (!msg.frameInfo.mainFrame || ![msg.body isKindOfClass:NSDictionary.class]) return;
    NSString *type = msg.body[@"type"];
    id data = msg.body[@"data"];
    if ([type isEqual:@"ready"] && !self.ready) {
        self.ready = YES;
        [self refreshVisibility];
        puts("ready"); fflush(stdout);
    } else if ([type isEqual:@"page-hidden"] && [data isKindOfClass:NSNumber.class]) {
        self.pageHidden = [data boolValue];
        puts(self.pageHidden ? "page-hidden" : "page-visible");
        fflush(stdout);
        if (self.pageHidden) {
            self.hover.fireDate = NSDate.distantFuture;
            [self setClickThrough:YES];
        } else if (self.panel.visible && !self.petClosed && !self.covered) {
            self.hover.fireDate = NSDate.date;
            [self updatePointer];
        }
    } else if ([type isEqual:@"menu"] && [data isKindOfClass:NSDictionary.class]) {
        [self showPetMenu:data];
    } else if ([type isEqual:@"dock"] && [data isKindOfClass:NSDictionary.class]) {
        NSRect f = self.panel.frame;
        BOOL reset = [data[@"reset"] boolValue];
        self.dockSide = !reset && [data[@"side"] isKindOfClass:NSString.class] ? data[@"side"] : nil;
        NSScreen *screen = reset ? NSScreen.screens.firstObject : screenAt(NSMakePoint(NSMidX(f), NSMidY(f)));
        NSRect area = screen.visibleFrame;
        if (reset) f.origin = NSMakePoint(NSMaxX(area)-NSWidth(f)-24,NSMinY(area)+24);
        else if ([data[@"side"] isEqual:@"left"]) f.origin.x = NSMinX(area);
        else if ([data[@"side"] isEqual:@"right"]) f.origin.x = NSMaxX(area)-NSWidth(f);
        [self.panel setFrameOrigin:clampOrigin(f.origin, screen, f.size, self.bottomInset)];
    } else if ([type isEqual:@"drop"]) {
        NSRect f = self.panel.frame, area = screenAt(NSEvent.mouseLocation).visibleFrame;
        NSString *side = NSMinX(f)-NSMinX(area)<=16 ? @"left" : (NSMaxX(area)-NSMaxX(f)<=16 ? @"right" : @"");
        NSString *js = [NSString stringWithFormat:@"window.dispatchEvent(new CustomEvent('whale-edge',{detail:'%@'}))",side];
        [self.view evaluateJavaScript:js completionHandler:nil];
    } else if ([type isEqual:@"closed"] && [data isKindOfClass:NSNumber.class]) {
        self.petClosed = [data boolValue];
        if (self.petClosed) [self savePosition];
        [self refreshVisibility];
    } else if ([type isEqual:@"disconnected"]) {
        // A hidden WKWebView may suspend JS timers during fullscreen or screen sleep.
        [self performSelector:@selector(lostHost) withObject:nil afterDelay:8];
    } else if ([type isEqual:@"connected"]) {
        [NSObject cancelPreviousPerformRequestsWithTarget:self selector:@selector(lostHost) object:nil];
    } else if ([type isEqual:@"foot"] && [data isKindOfClass:NSNumber.class]) {
        NSRect f = self.panel.frame;
        CGFloat foot = [data doubleValue];
        if (!isfinite(foot) || foot <= 0 || foot > NSHeight(f)) return;
        NSScreen *screen = screenAt(NSMakePoint(NSMidX(f), NSMidY(f) + self.bottomInset/2));
        CGFloat oldBottom = NSMinY(screen.visibleFrame) - self.bottomInset;
        self.bottomInset = NSHeight(f) - foot;
        NSPoint p = f.origin;
        if (fabs(p.y - oldBottom) <= 1) p.y = NSMinY(screen.visibleFrame) - self.bottomInset;
        p = clampOrigin(p, screen, f.size, self.bottomInset);
        if (!NSEqualPoints(p, f.origin)) [self.panel setFrameOrigin:p];
    } else if ([type isEqual:@"pass"] && [data isKindOfClass:NSNumber.class]) {
        if (!self.pageHidden && !NSEvent.pressedMouseButtons) [self setClickThrough:[data boolValue]];
    } else if ([type isEqual:@"move"] && [data isKindOfClass:NSArray.class] && [data count] == 2) {
        NSRect f = self.panel.frame;
        NSPoint p = NSMakePoint(f.origin.x + [data[0] doubleValue], f.origin.y - [data[1] doubleValue]);
        if (isfinite(p.x) && isfinite(p.y))
            [self.panel setFrameOrigin:clampOrigin(p, screenAt(NSEvent.mouseLocation), f.size, self.bottomInset)];
    } else if ([type isEqual:@"quit"]) [NSApp terminate:nil];
}
- (void)lostHost { [NSApp terminate:nil]; }
- (void)webView:(WKWebView *)view decidePolicyForNavigationAction:(WKNavigationAction *)action
    decisionHandler:(void (^)(WKNavigationActionPolicy))decision {
    decision(action.targetFrame.mainFrame && [action.request.URL isEqual:self.page] ?
        WKNavigationActionPolicyAllow : WKNavigationActionPolicyCancel);
}
- (void)webView:(WKWebView *)view didFailProvisionalNavigation:(WKNavigation *)nav withError:(NSError *)error {
    [NSApp terminate:nil];
}
- (void)webViewWebContentProcessDidTerminate:(WKWebView *)view { [NSApp terminate:nil]; }
@end

int main(int argc, const char *argv[]) {
    @autoreleasepool {
        [NSApplication sharedApplication];
        [NSApp setActivationPolicy:NSApplicationActivationPolicyAccessory];
        NSString *home = NSProcessInfo.processInfo.environment[@"DSH_HOME"] ?: [NSHomeDirectory() stringByAppendingPathComponent:@".dsh"];
        Companion *pet = [Companion new];
        pet.directory = [home stringByAppendingPathComponent:@"whale-pet"];
        NSString *host = nil;
        for (NSString *arg in NSProcessInfo.processInfo.arguments)
            if ([arg hasPrefix:@"--host-pid="]) host = [NSString stringWithFormat:@"companion-%d.json", [[arg substringFromIndex:11] intValue]];
        NSArray *files = host ? @[host] : [NSFileManager.defaultManager contentsOfDirectoryAtPath:pet.directory error:nil];
        for (NSString *name in files) {
            if (![name hasPrefix:@"companion-"] || ![name hasSuffix:@".json"]) continue;
            NSDictionary *config = readJSON([pet.directory stringByAppendingPathComponent:name]);
            NSString *token = config[@"token"];
            if (![config[@"port"] isKindOfClass:NSNumber.class]) continue;
            int port = [config[@"port"] intValue];
            if (port < 1 || port > 65535 || ![token isKindOfClass:NSString.class] ||
                [token rangeOfString:@"^[a-f0-9]{64}$" options:NSRegularExpressionSearch].location == NSNotFound) continue;
            [pet start:[NSURL URLWithString:[NSString stringWithFormat:@"http://127.0.0.1:%d/native/%@/index.html",port,token]]];
            [NSApp run];
            return 0;
        }
        fprintf(stderr,"没有可连接的桌面伙伴 Host。\n");
        return 1;
    }
}
