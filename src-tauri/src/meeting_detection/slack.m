#import <AppKit/AppKit.h>
#import <ApplicationServices/ApplicationServices.h>

// No screen capture, window contents or chat text cross the AX boundary.
static id attribute(AXUIElementRef node, CFStringRef key) {
    CFTypeRef v = NULL;
    if (AXUIElementCopyAttributeValue(node, key, &v) != kAXErrorSuccess) return nil;
    return CFBridgingRelease(v);
}

static NSString *label(AXUIElementRef node) {
    for (NSString *k in @[@"AXDescription", @"AXTitle", @"AXHelp"]) {
        id v = attribute(node, (__bridge CFStringRef)k);
        if ([v isKindOfClass:NSString.class] && [v length]) return v;
    }
    return @"";
}

static BOOL matches(NSString *text, NSString *pattern) {
    return [text rangeOfString:pattern options:NSRegularExpressionSearch | NSCaseInsensitiveSearch].location != NSNotFound;
}

static void classify(NSString *s,BOOL control,NSMutableDictionary *result,NSMutableSet *names){
        if (control) {
            if (matches(s,@"^(leave|end) (the )?huddle\\b")) result[@"joined"]=@YES;
            if (matches(s,@"^(unmute|mute)( (my |your )?(microphone|mic|yourself))?(\\s*[(,⌘]|$)")) {
                NSNumber *muted=@([s.lowercaseString hasPrefix:@"unmute"]);
                if (result[@"muted"] && ![result[@"muted"] isEqual:muted]) result[@"muted"]=NSNull.null;
                else result[@"muted"]=muted;
            }
        }
        if (matches(s,@"^.{1,96}( is speaking|, speaking)$")) {
            NSRange range = [s rangeOfString:@"( is speaking|, speaking)$" options:NSRegularExpressionSearch | NSCaseInsensitiveSearch];
            NSString *name=[s substringToIndex:range.location];
            if (![name.lowercaseString isEqual:@"you"] && ![name.lowercaseString hasSuffix:@"(you)"]) [names addObject:name];
        }
}

#ifdef VOX_TEST
int main(void) {
    @autoreleasepool {
        NSMutableDictionary *frame=[NSMutableDictionary dictionary];
        NSMutableSet *speakers=[NSMutableSet set];
        classify(@"Leave huddle",YES,frame,speakers);
        classify(@"Unmute microphone (⌘⇧M)",YES,frame,speakers);
        classify(@"Priya is speaking",NO,frame,speakers);
        classify(@"You (you) is speaking",NO,frame,speakers);
        classify(@"Mute notifications",YES,frame,speakers);
        if (![frame[@"joined"] boolValue] || ![frame[@"muted"] boolValue] ||
            speakers.count!=1 || ![speakers containsObject:@"Priya"]) return 1;
        classify(@"Mute yourself",YES,frame,speakers);
        if (frame[@"muted"]!=NSNull.null) return 2;
        [frame removeAllObjects];
        classify(@"Mute mic",YES,frame,speakers);
        if (![frame[@"muted"] isEqual:@NO]) return 3;
        return 0;
    }
}
#endif

static void scan(AXUIElementRef node, NSMutableDictionary *result, NSMutableSet *names,
                 NSInteger depth, int *budget, double deadline) {
    if (depth > 32 || --*budget < 0 || CFAbsoluteTimeGetCurrent() > deadline) return;
    NSString *role = attribute(node,kAXRoleAttribute);
    if ([role isEqual:@"AXList"] && [label(node).lowercaseString containsString:@"messages"]) return;
    if ([role isEqual:@"AXTextArea"] || [role isEqual:@"AXTextField"] ||
        [role isEqual:@"AXStaticText"] || [role isEqual:@"AXMenuBar"]) return;
    if ([role isEqual:@"AXButton"] || [role isEqual:@"AXCheckBox"] ||
        [role isEqual:@"AXGroup"] || [role isEqual:@"AXImage"]) {
        NSString *s = label(node);
        classify(s,[role isEqual:@"AXButton"] || [role isEqual:@"AXCheckBox"],result,names);
    }
    NSArray *children=attribute(node,kAXChildrenAttribute);
    for (id child in children) {
        if (*budget<=0 || CFAbsoluteTimeGetCurrent()>deadline) break;
        scan((__bridge AXUIElementRef)child,result,names,depth+1,budget,deadline);
    }
}

int vox_slack_frame(char *out, size_t capacity) {
    @autoreleasepool {
        // macOS 27.3 can grant access to Slack alone. Check the target
        // directly because a global trust check may reject scoped grants.
        if (![NSProcessInfo.processInfo isOperatingSystemAtLeastVersion:(NSOperatingSystemVersion){27,3,0}]
            && !AXIsProcessTrusted()) return -1;
        NSRunningApplication *slack=[NSRunningApplication runningApplicationsWithBundleIdentifier:@"com.tinyspeck.slackmacgap"].firstObject;
        if (!slack) return 0;
        AXUIElementRef app=AXUIElementCreateApplication(slack.processIdentifier);
        AXUIElementSetMessagingTimeout(app,0.12);
        AXUIElementSetAttributeValue(app,CFSTR("AXManualAccessibility"),kCFBooleanTrue);
        NSArray *windows=attribute(app,kAXWindowsAttribute);
        CFRelease(app);
        for (id win in windows) {
            NSMutableDictionary *frame=[@{@"joined":@NO} mutableCopy];
            NSMutableSet *names=[NSMutableSet set];
            int budget=1100;
            AXUIElementRef node=(__bridge AXUIElementRef)win;
            scan(node,frame,names,0,&budget,CFAbsoluteTimeGetCurrent()+0.18);
            if (![frame[@"joined"] boolValue]) continue;
            if (names.count==1) frame[@"speaker"]=names.anyObject;
            NSData *data=[NSJSONSerialization dataWithJSONObject:frame options:0 error:nil];
            if (data.length>capacity) return 0;
            [data getBytes:out length:data.length];
            return (int)data.length;
        }
        return 0;
    }
}
