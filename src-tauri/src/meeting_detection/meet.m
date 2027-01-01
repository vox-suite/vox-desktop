#import <AppKit/AppKit.h>
#import <ApplicationServices/ApplicationServices.h>

// Keep browser data inside this process. Only the call state and at most one
// active display name leave this reader. Never take text from an arbitrary tab.
static id attr(id node, NSString *key) {
#ifdef VOX_MEET_TEST
    return [node objectForKey:key];
#else
    CFTypeRef value = NULL;
    if (AXUIElementCopyAttributeValue((__bridge AXUIElementRef)node,
            (__bridge CFStringRef)key, &value) != kAXErrorSuccess) return nil;
    return CFBridgingRelease(value);
#endif
}

static NSString *stringAttr(id node, NSString *key) {
    id value = attr(node, key);
    return [value isKindOfClass:NSString.class] ? value : @"";
}

static BOOL isMeet(id node) {
    id value = attr(node, @"AXURL");
    if (!value) value = attr(node, @"AXDocument");
    NSURL *url = [value isKindOfClass:NSURL.class] ? value :
        ([value isKindOfClass:NSString.class] ? [NSURL URLWithString:value] : nil);
    return [url.scheme.lowercaseString isEqual:@"https"] &&
           [url.host.lowercaseString isEqual:@"meet.google.com"] &&
           (!url.port || url.port.integerValue == 443) && url.path.length > 1;
}

typedef struct {
    double deadline;
    int budget;
    int pages;
    int leaves;
    BOOL muted;
    BOOL unmuted;
    BOOL incomplete;
} Scan;

static void addName(NSMutableSet *names, NSString *raw) {
    NSString *name = [raw stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet];
    if (!name.length || name.length > 96 ||
        [name.lowercaseString isEqual:@"you"] || [name.lowercaseString isEqual:@"me"] ||
        [name.lowercaseString hasSuffix:@"(you)"] || [name.lowercaseString containsString:@"presenting"] ||
        [name rangeOfCharacterFromSet:NSCharacterSet.controlCharacterSet].location != NSNotFound) return;
    [names addObject:name];
}

// Batch the cross-process reads inside the verified page. Do not request AXValue
// here: only a specifically marked participant name can supply that attribute.
static NSDictionary *details(id node) {
#ifdef VOX_MEET_TEST
    return node;
#else
    NSArray *keys = @[@"AXRole", @"AXDescription", @"AXTitle", @"AXDOMClassList", @"AXChildren"];
    CFArrayRef result = NULL;
    if (AXUIElementCopyMultipleAttributeValues((__bridge AXUIElementRef)node,
            (__bridge CFArrayRef)keys, 0, &result) != kAXErrorSuccess) return nil;
    NSArray *values = CFBridgingRelease(result);
    if (values.count != keys.count) return nil;
    return [NSDictionary dictionaryWithObjects:values forKeys:keys];
#endif
}

static BOOL control(NSString *label, NSString *action) {
    return [label isEqual:action] || [label hasPrefix:[action stringByAppendingString:@" ("]];
}

static void walk(id node, Scan *s, int depth, BOOL inMeet, BOOL nameNode,
                 NSMutableSet *names, NSMutableArray *groups, NSMutableArray *markers) {
    if (s->incomplete) return;
    if (depth > 48 || --s->budget < 0 || CFAbsoluteTimeGetCurrent() > s->deadline) {
        s->incomplete = YES;
        return;
    }
    NSDictionary *fields = inMeet ? details(node) : nil;
    NSString *role = inMeet ? fields[@"AXRole"] : stringAttr(node, @"AXRole");
    if (![role isKindOfClass:NSString.class] || !role.length) {
        s->incomplete = YES;
        return;
    }
    if ([role isEqual:@"AXWebArea"]) {
        // Never enter nested frames or pages from another origin.
        if (inMeet || !isMeet(node)) return;
        s->pages++;
        inMeet = YES;
        fields = details(node);
        if (!fields) { s->incomplete = YES; return; }
    }
    if ([role isEqual:@"AXMenuBar"] || [role isEqual:@"AXTextField"] ||
        [role isEqual:@"AXTextArea"] || [role isEqual:@"AXList"] ||
        [role isEqual:@"AXMenu"] || [role isEqual:@"AXLink"]) return;
    BOOL grouped = inMeet && [role isEqual:@"AXGroup"];
    if (inMeet && ![role isEqual:@"AXWebArea"]) {
        NSString *desc = fields[@"AXDescription"];
        if (![desc isKindOfClass:NSString.class] || !desc.length) desc = fields[@"AXTitle"];
        if (![desc isKindOfClass:NSString.class]) desc = @"";
        NSString *lower = desc.lowercaseString;
        if ([lower containsString:@"in-call messages"] || [lower containsString:@"chat"] ||
            [lower containsString:@"captions"] || [lower hasSuffix:@"(you)"]) return;
        if ([role isEqual:@"AXButton"] || [role isEqual:@"AXCheckBox"]) {
            if (control(lower, @"leave call") || control(lower, @"leave meeting")) s->leaves++;
            if (control(lower, @"turn on microphone") || control(lower, @"unmute microphone")) s->muted = YES;
            if (control(lower, @"turn off microphone") || control(lower, @"mute microphone")) s->unmuted = YES;
            return;
        }
        if ([role isEqual:@"AXGroup"] || [role isEqual:@"AXImage"]) {
            if ([lower hasSuffix:@" is speaking"])
                addName(names, [desc substringToIndex:desc.length - @" is speaking".length]);
            if ([lower hasPrefix:@"speaking: "]) addName(names, [desc substringFromIndex:@"speaking: ".length]);
        }
        // A speaking ring and a display label may be siblings. Remember the
        // ring's nearest groups, then resolve only a group holding one name.
        if (grouped) [groups addObject:[NSMutableSet set]];
        id classes = fields[@"AXDOMClassList"];
        if ([classes isKindOfClass:NSArray.class]) {
            if ([classes containsObject:@"v5h6Xc"]) {
                NSUInteger count = MIN(groups.count, 7);
                [markers addObject:[groups subarrayWithRange:NSMakeRange(groups.count-count, count)]];
            }
            nameNode |= [classes containsObject:@"notranslate"] || [classes containsObject:@"zWGUib"] ||
                        [classes containsObject:@"XEazBc"] || [classes containsObject:@"dwSJ2e"];
        }
        if ([role isEqual:@"AXStaticText"]) {
            if (nameNode) {
                NSString *name = stringAttr(node, @"AXValue");
                for (NSMutableSet *group in groups) addName(group, name);
            }
            return;
        }
    }
    NSArray *children = inMeet ? fields[@"AXChildren"] : attr(node, @"AXChildren");
    if ([children isKindOfClass:NSArray.class]) {
        for (id child in children) {
            walk(child, s, depth+1, inMeet, nameNode, names, groups, markers);
            if (s->incomplete) return;
        }
    }
    if (grouped) [groups removeLastObject];
}

static NSDictionary *frame(NSArray *windows, double deadline) {
    Scan s = {.deadline=deadline, .budget=1800};
    NSMutableSet *names = [NSMutableSet set];
    NSMutableArray *markers = [NSMutableArray array];
    for (id window in windows) walk(window, &s, 0, NO, NO, names, [NSMutableArray array], markers);
    if (!s.leaves) return nil;
    NSMutableDictionary *result = [@{@"joined":@YES} mutableCopy];
    if (s.incomplete || s.pages != 1 || s.leaves != 1 || CFAbsoluteTimeGetCurrent() > deadline) return result;
    for (NSArray *path in markers) {
        for (NSSet *group in path.reverseObjectEnumerator) {
            if (!group.count) continue;
            if (group.count == 1) [names addObject:group.anyObject];
            break;
        }
    }
    if (s.muted != s.unmuted) result[@"muted"] = @(s.muted);
    if (names.count == 1) result[@"speaker"] = names.anyObject;
    return result;
}

#ifndef VOX_MEET_TEST
int vox_meet_frame(const char *bundle, char *out, size_t capacity) {
    @autoreleasepool {
        if (![NSProcessInfo.processInfo isOperatingSystemAtLeastVersion:(NSOperatingSystemVersion){27,3,0}]
            && !AXIsProcessTrusted()) return 0;
        NSArray<NSRunningApplication *> *apps = [NSRunningApplication runningApplicationsWithBundleIdentifier:
            [NSString stringWithUTF8String:bundle]];
        if (apps.count != 1) return 0;
        AXUIElementRef app = AXUIElementCreateApplication(apps.firstObject.processIdentifier);
        if (!app) return 0;
        AXUIElementSetMessagingTimeout(app, 0.1);
        AXUIElementSetAttributeValue(app, CFSTR("AXManualAccessibility"), kCFBooleanTrue);
        NSArray *windows = attr((__bridge id)app, @"AXWindows");
        CFRelease(app);
        NSDictionary *state = frame(windows, CFAbsoluteTimeGetCurrent()+0.35);
        if (!state) return 0;
        NSData *bytes = [NSJSONSerialization dataWithJSONObject:state options:0 error:nil];
        if (bytes.length > capacity) return 0;
        [bytes getBytes:out length:bytes.length];
        return (int)bytes.length;
    }
}
#else
int main(void) {
    @autoreleasepool {
        NSDictionary *tile = @{@"AXRole":@"AXGroup", @"AXDOMClassList":@[@"v5h6Xc"], @"AXChildren":@[
            @{@"AXRole":@"AXStaticText", @"AXValue":@"Priya", @"AXDOMClassList":@[@"notranslate"]}]};
        NSMutableArray *children = [@[
            @{@"AXRole":@"AXButton", @"AXDescription":@"Leave call"},
            @{@"AXRole":@"AXButton", @"AXDescription":@"Turn off microphone (⌘ + d)"}, tile,
            @{@"AXRole":@"AXGroup", @"AXDescription":@"Chat", @"AXChildren":@[
                @{@"AXRole":@"AXGroup", @"AXDescription":@"Sam is speaking"}]}] mutableCopy];
        NSMutableDictionary *page = [@{@"AXRole":@"AXWebArea",@"AXURL":@"https://meet.google.com/abc-defg-hij",
                                       @"AXChildren":children} mutableCopy];
        double deadline = CFAbsoluteTimeGetCurrent()+1;
        NSDictionary *first = frame(@[page],deadline);
        if (![first[@"speaker"] isEqual:@"Priya"] || ![first[@"muted"] isEqual:@NO]) return 1;
        NSDictionary *multiple = frame(@[page,page],deadline);
        if (!multiple || multiple[@"muted"] || multiple[@"speaker"] || frame(@[page],0)) return 2;
        children[2] = @{@"AXRole":@"AXGroup", @"AXChildren":@[
            @{@"AXRole":@"AXGroup", @"AXDOMClassList":@[@"v5h6Xc"]},
            @{@"AXRole":@"AXStaticText", @"AXValue":@"Priya", @"AXDOMClassList":@[@"notranslate"]}]};
        if (![frame(@[page],deadline)[@"speaker"] isEqual:@"Priya"]) return 6;
        [children addObject:@{@"AXRole":@"AXGroup",@"AXDescription":@"Sam is speaking"}];
        [children addObject:@{@"AXRole":@"AXButton",@"AXDescription":@"Turn on microphone"}];
        NSDictionary *ambiguous = frame(@[page],deadline);
        if (!ambiguous || ambiguous[@"speaker"] || ambiguous[@"muted"]) return 3;
        page[@"AXURL"]=@"https://meet.google.com.example.org/abc";
        if (frame(@[page],deadline)) return 4;
        page[@"AXURL"]=@"https://meet.google.com/abc";
        [children removeObjectAtIndex:1];
        [children removeObjectAtIndex:1];
        [children addObject:@{@"AXRole":@"AXButton",@"AXDescription":@"Mute microphone for everyone"}];
        NSDictionary *muted = frame(@[page],deadline);
        if (![muted[@"muted"] isEqual:@YES] || ![muted[@"speaker"] isEqual:@"Sam"]) return 7;
        [children removeObjectAtIndex:0];
        if (frame(@[page],deadline)) return 5;
    }
    return 0;
}
#endif
