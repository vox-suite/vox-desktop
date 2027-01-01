import SwiftUI
import WidgetKit

private struct Moment: TimelineEntry {
    let date = Date()
}

private struct Provider: TimelineProvider {
    func placeholder(in context: Context) -> Moment { Moment() }
    func getSnapshot(in context: Context, completion: @escaping (Moment) -> Void) {
        completion(Moment())
    }
    func getTimeline(in context: Context, completion: @escaping (Timeline<Moment>) -> Void) {
        completion(Timeline(entries: [Moment()], policy: .never))
    }
}

private struct Hills: View {
    var body: some View {
        Canvas { context, size in
            let w = size.width, h = size.height
            context.fill(Path(ellipseIn: CGRect(x: w*0.4, y: 0, width: h*0.7, height: h*0.7)), with: .color(.orange))
            for (i, heights) in [[0.8,0.47,0.6,0.32],[0.72,0.85,0.55,0.64],[0.66,0.89,0.93,0.78]].enumerated() {
                var path = Path()
                path.move(to: CGPoint(x:0, y:h))
                for (idx, y) in heights.enumerated() {
                    path.addLine(to: CGPoint(x:w * CGFloat(idx) / CGFloat(3), y:h * CGFloat(y)))
                }
                path.addLine(to: CGPoint(x:w, y:h))
                context.fill(path, with:.color([Color.gray.opacity(0.55), .teal, .indigo][i]))
            }
        }
        .accessibilityHidden(true)
    }
}

private struct Capture: View {
    @Environment(\.widgetFamily) var family
    private func link(_ label: String, _ mode: String, _ icon: String) -> some View {
        Link(destination: URL(string: "vox://kram/capture?mode="+mode)!) {
            VStack(spacing: 4) {
                Image(systemName:icon).font(.body)
                Text(label).font(.caption.bold()).minimumScaleFactor(0.8).lineLimit(1)
            }
            .frame(maxWidth:.infinity, maxHeight:.infinity)
            .background(.primary.opacity(0.06), in: RoundedRectangle(cornerRadius:12))
        }
    }
    var body: some View {
        VStack(spacing:7) {
            HStack {
                Text("Kram").font(.title2.bold())
                Spacer()
                Hills().frame(width:family == .systemSmall ? 42 : 74,height:28)
            }
            if family == .systemSmall {
                link("Record", "pages", "plus")
            } else {
                HStack(spacing:6) {
                    link("Push-ups","push","dumbbell")
                    link("Reading","pages","book")
                    link("Other","once","plus")
                }
                HStack {
                    Link("10 push-ups ↗", destination:URL(string:"vox://kram/capture?mode=ten")!)
                    Spacer()
                    Link("I read today ↗",destination:URL(string:"vox://kram/capture?mode=day")!)
                }.font(.caption.bold()).padding(.horizontal,8)
            }
        }
        .containerBackground(for:.widget) { Color(nsColor:.windowBackgroundColor) }
        .widgetURL(URL(string:"vox://kram/capture?mode=pages"))
    }
}

@main
struct KramWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind:"com.voxagent.desktop.kram",provider:Provider()) { _ in Capture() }
            .configurationDisplayName("Kram")
            .description("Open Vox to record one personal action.")
            .supportedFamilies([.systemSmall,.systemMedium])
    }
}
