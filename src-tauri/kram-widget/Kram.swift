import AppIntents
import Darwin
import SwiftUI
import WidgetKit

private let kind = "com.voxagent.desktop.kram"
private final class NoRedirect: NSObject, URLSessionTaskDelegate {
  func urlSession(
    _ session: URLSession, task: URLSessionTask,
    willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest,
    completionHandler: @escaping @Sendable (URLRequest?) -> Void
  ) {
    completionHandler(nil)
  }
}
private struct Session: Decodable {
  let owner, ticket, endpoint, accent: String
  static func read() -> Session? {
    guard let home = getpwuid(getuid())?.pointee.pw_dir else { return nil }
    let file = URL(fileURLWithPath: String(cString: home))
      .appendingPathComponent(
        "Library/Application Support/com.voxagent.desktop/ActionWidget/session.json")
    guard let data = try? Data(contentsOf: file) else { return nil }
    return try? JSONDecoder().decode(Session.self, from: data)
  }
  func request(_ path: String, _ body: Data? = nil) async throws -> Data {
    guard let url = URL(string: endpoint + path), url.scheme == "https" || url.host == "127.0.0.1"
    else { throw URLError(.badURL) }
    // An encrypted write also updates the last-confirmed date. Give Core
    // time to acknowledge both before offering to retry the same operation.
    var request = URLRequest(
      url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: body == nil ? 10 : 25)
    request.setValue(ticket, forHTTPHeaderField: "x-vox-widget")
    if let body {
      request.httpMethod = "POST"
      request.setValue("application/json", forHTTPHeaderField: "Content-Type")
      request.httpBody = body
    }
    let session = URLSession(configuration: .ephemeral, delegate: NoRedirect(), delegateQueue: nil)
    defer { session.finishTasksAndInvalidate() }
    let (data, response) = try await session.data(for: request)
    guard (response as? HTTPURLResponse)?.statusCode == 200 else {
      throw URLError(.badServerResponse)
    }
    return data
  }
}
private struct Item: Codable {
  let id, name, icon, mode, unit: String
  let options: [String]
  var last_at: String?
  var latest: String {
    guard let last_at else { return "Not yet" }
    let fmt = ISO8601DateFormatter()
    fmt.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    guard let date = fmt.date(from: last_at) ?? ISO8601DateFormatter().date(from: last_at) else {
      return "Not yet"
    }
    if Calendar.current.isDateInToday(date) { return "Today" }
    if Calendar.current.isDateInYesterday(date) { return "Yesterday" }
    return date.formatted(.dateTime.month(.abbreviated).day())
  }
}
private struct ListReply: Decodable { let actions: [Item] }
private struct Receipt: Decodable { let ok: Bool }
private struct Submission: Codable {
  let action_id: String
  let value: Decimal?
  var operation_id = UUID().uuidString
  var occurred_at = ISO8601DateFormatter().string(from: Date())
  var time_zone = TimeZone.current.identifier
  var source = "mac_widget"
}
private struct State: Codable {
  let owner: String
  var items = [Item]()
  var selected: String?
  var page = 0
  var amount = 10  // tenths
  var pending: Submission?
  var offline = false
  var renderedLocally: Date?
  var revision = UUID().uuidString
  var item: Item? { items.first { $0.id == selected } }
  static func read(_ owner: String, _ size: String) -> State {
    if let data = UserDefaults.standard.data(forKey: size),
      let state = try? JSONDecoder().decode(Self.self, from: data), state.owner == owner
    {
      return state
    }
    return State(owner: owner)
  }
  func write(_ size: String) throws {
    UserDefaults.standard.set(try JSONEncoder().encode(self), forKey: size)
  }
  mutating func adjust(_ step: Int, _ item: Item) {
    if item.mode == "pick" {
      let count = max(item.options.count, 1)
      amount = (amount + step + count) % count
    } else {
      let factor = item.mode == "measure" ? 1 : 10
      amount = max(factor, min(9_999_999_990, amount + step * factor))
    }
  }
  mutating func submit(_ session: Session, _ size: String) async throws {
    guard let item else { return }
    if pending == nil {
      let amountValue = Decimal(amount) / (item.mode == "pick" ? 1 : 10)
      pending = Submission(action_id: item.id, value: item.mode == "mark" ? nil : amountValue)
      try write(size)
    }
    let data = try await session.request("finish", JSONEncoder().encode(pending))
    guard try JSONDecoder().decode(Receipt.self, from: data).ok else {
      throw URLError(.cannotParseResponse)
    }
    if let index = items.firstIndex(where: { $0.id == selected }) {
      items[index].last_at = pending?.occurred_at
    }
    pending = nil
    selected = nil
    offline = false
  }
}
private actor Store {
  static let shared = Store()
  func update(_ size: String, _ command: String = "", _ revision: String = "") async -> State {
    guard let session = Session.read() else {
      UserDefaults.standard.removeObject(forKey: size)
      return State(owner: "")
    }
    var state = State.read(session.owner, size)
    let count = size == "small" ? 2 : 3
    // WidgetKit requests a fresh timeline after every button. Reuse the
    // local edit immediately, even when the network is slow.
    if command.isEmpty, let last = state.renderedLocally, Date().timeIntervalSince(last) < 3 {
      return state
    }
    if !command.isEmpty && state.revision != revision { return state }
    if !command.isEmpty {
      state.revision = UUID().uuidString
      state.renderedLocally = Date()
    }
    do {
      switch command {
      case "next": state.page = (state.page + 1) % max(1, (state.items.count + count - 1) / count)
      case "back": if state.pending == nil { state.selected = nil }
      case "record":
        try await state.submit(session, size)
      case "", "refresh":
        if state.pending == nil {
          let data = try await session.request("actions")
          state.items = try JSONDecoder().decode(ListReply.self, from: data).actions
          state.offline = false
          if state.page * count >= state.items.count { state.page = 0 }
          if state.item == nil { state.selected = nil }

        }
      default:
        if let step = Int(command), let item = state.item {
          state.adjust(step, item)
        } else if let item = state.items.first(where: { $0.id == command }) {
          state.selected = item.id
          state.amount = item.mode == "pick" ? 0 : 10
        }
      }
    } catch { state.offline = true }
    guard Session.read()?.owner == session.owner else { return State(owner: "") }
    if command.isEmpty {
      let current = State.read(session.owner, size)
      if current.revision != state.revision && !current.items.isEmpty { return current }
    }
    try? state.write(size)
    return state
  }
}
struct ChangeAction: AppIntent {
  static var title: LocalizedStringResource = "Record an action"
  static var openAppWhenRun: Bool = false
  static var isDiscoverable: Bool = false
  @Parameter(title: "Command") var command: String
  @Parameter(title: "Size") var size: String
  @Parameter(title: "Revision") var revision: String
  init() {}
  init(_ command: String, _ size: String, _ revision: String) {
    self.command = command
    self.size = size
    self.revision = revision
  }
  func perform() async throws -> some IntentResult {
    _ = await Store.shared.update(size, command, revision)
    WidgetCenter.shared.reloadTimelines(ofKind: kind)
    return .result()
  }
}
private struct Entry: TimelineEntry {
  let date = Date()
  let state: State
  let accent: String
}
private struct Provider: TimelineProvider {
  func placeholder(in context: Context) -> Entry { Entry(state: State(owner: ""), accent: "blue") }
  func getSnapshot(in context: Context, completion: @escaping (Entry) -> Void) {
    completion(placeholder(in: context))
  }
  func getTimeline(in context: Context, completion: @escaping (Timeline<Entry>) -> Void) {
    let size = context.family == .systemSmall ? "small" : "medium"
    Task {
      let state = await Store.shared.update(size)
      let entry = Entry(state: state, accent: Session.read()?.accent ?? "blue")
      completion(Timeline(entries: [entry], policy: .after(Date().addingTimeInterval(900))))
    }
  }
}
private struct Glyph: View {
  let name: String
  var body: some View {
    let (plane, path) = glyph(name)
    ZStack {
      plane.fill().opacity(0.24)
      path.stroke(style: StrokeStyle(lineWidth: 1.65, lineCap: .round, lineJoin: .round))
    }
    .frame(width: 24, height: 24).widgetAccentable()
  }
}
extension View {
  fileprivate func actionGlass(_ accent: Color) -> some View {
    // WidgetKit can drop the whole label when archiving a live glass effect.
    // Keep text and symbols above a static, translucent capsule.
    background {
      Capsule().fill(LinearGradient(
        colors: [accent.opacity(0.18), accent.opacity(0.08), accent.opacity(0.14)],
        startPoint: .topLeading, endPoint: .bottomTrailing
      ))
    }
    .overlay { Capsule().strokeBorder(accent.opacity(0.23), lineWidth: 0.7) }
    .contentShape(Capsule())
  }
}
private struct Panel: View {
  let entry: Entry
  @Environment(\.widgetFamily) var family
  @Environment(\.colorScheme) var scheme
  var state: State { entry.state }
  var small: Bool { family == .systemSmall }
  var count: Int { small ? 2 : 3 }
  var accent: Color {
    let dark = scheme == .dark
    let rgb: Int =
      switch entry.accent {
      case "orange": dark ? 0xffab65 : 0x994108
      case "red": dark ? 0xff9099 : 0xac243c
      default: dark ? 0x86aaff : 0x2b64c4
      }
    return Color(
      red: Double(rgb >> 16) / 255, green: Double((rgb >> 8) & 255) / 255,
      blue: Double(rgb & 255) / 255)
  }
  func intent(_ command: String) -> ChangeAction {
    ChangeAction(command, small ? "small" : "medium", state.revision)
  }
  func control(_ command: String, _ symbol: String, _ label: String) -> some View {
    Button(intent: intent(command)) {
      Image(systemName: symbol).font(.caption.bold()).frame(width: 26, height: 26).actionGlass(
        .secondary)
    }.buttonStyle(.plain).accessibilityLabel(label)
  }
  func jump(_ sign: Int, _ mode: String) -> some View {
    Button(intent: intent(String(sign * 10))) {
      Text((sign > 0 ? "+" : "−") + (mode == "measure" ? "1" : "10"))
        .font(.caption.bold()).frame(width: 35, height: 26).actionGlass(.secondary)
    }.buttonStyle(.plain)
      .accessibilityLabel(
        (sign > 0 ? "Increase by " : "Decrease by ") + (mode == "measure" ? "1" : "10"))
  }
  @ViewBuilder func editor(_ item: Item) -> some View {
    HStack(spacing: 5) {
      if state.pending == nil { control("back", "chevron.left", "Back") }
      Text(item.name).font(.headline).lineLimit(1)
      Spacer()
      Glyph(name: item.icon).foregroundStyle(accent)
    }
    Spacer(minLength: 1)
    if state.pending != nil {
      Text("Save unconfirmed").font(.caption)
    } else if item.mode != "mark" {
      let pick = item.mode == "pick"
      let label =
        pick
        ? item.options[state.amount]
        : "\(Decimal(state.amount)/10)\(item.mode=="time" ? " min" : item.unit.isEmpty ? "" : " "+item.unit)"
      HStack(spacing: 4) {
        if !pick && !small { jump(-1, item.mode) }
        control("-1", pick ? "chevron.left" : "minus", "Previous")
        Text(label).font(.system(size: pick ? 15 : 21, weight: .medium, design: .rounded))
          .minimumScaleFactor(0.55).lineLimit(1).frame(maxWidth: .infinity)
        control("1", pick ? "chevron.right" : "plus", "Next")
        if !pick && !small { jump(1, item.mode) }
      }
    }
    Spacer(minLength: 1)
    Button(intent: intent("record")) {
      Text(state.pending == nil ? "Record" : "Retry").font(.subheadline.bold()).frame(
        maxWidth: .infinity, minHeight: 29
      ).foregroundStyle(accent).actionGlass(accent)
    }.buttonStyle(.plain).accessibilityLabel(state.pending == nil ? "Record" : "Retry")
  }
  var body: some View {
    VStack(spacing: 3) {
      if let item = state.item {
        editor(item)
      } else {
        HStack(spacing: 4) {
          Text("Actions").font(.headline)
          Spacer()
          control(
            "refresh",
            state.offline ? "exclamationmark.arrow.triangle.2.circlepath" : "arrow.clockwise",
            "Refresh")
          if state.items.count > count { control("next", "chevron.right", "Next page") }
        }
        if state.items.isEmpty {
          Spacer()
          Glyph(name: "spark").foregroundStyle(accent)
          Text(
            state.owner.isEmpty
              ? "Sign in to Vox"
              : state.offline ? "Refresh or sign in to Vox" : "Add in Vox Settings → Actions"
          ).font(.caption).multilineTextAlignment(.center).foregroundStyle(.secondary)
          Spacer()
        } else {
          ForEach(Array(state.items.dropFirst(state.page * count).prefix(count)), id: \.id) {
            item in
            Button(intent: intent(item.id)) {
              HStack(spacing: 7) {
                Glyph(name: item.icon).foregroundStyle(accent).frame(width: 29, height: 29)
                  .background(accent.opacity(0.12), in: Circle())
                VStack(alignment: .leading, spacing: 0) {
                  Text(item.name).font(.subheadline.weight(.medium)).lineLimit(1)
                  if small { Text(item.latest).font(.caption2).foregroundStyle(.secondary) }
                }
                Spacer(minLength: 0)
                if !small {
                  Text(item.latest).font(.caption).foregroundStyle(.secondary)
                  Image(systemName: "chevron.right").font(.caption2).foregroundStyle(.tertiary)
                }
              }.padding(.horizontal, 5).frame(maxWidth: .infinity, minHeight: 32).background(
                .primary.opacity(0.045), in: RoundedRectangle(cornerRadius: 16))
            }.buttonStyle(.plain).privacySensitive()
          }
          Spacer(minLength: 0)
        }
      }
    }.padding(9).containerBackground(for: .widget) {
      Rectangle().fill(.ultraThinMaterial)
      LinearGradient(
        colors: [accent.opacity(0.16), .clear, .white.opacity(0.07)], startPoint: .topLeading,
        endPoint: .bottomTrailing)
    }.privacySensitive()
  }
}
@main
struct KramWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: kind, provider: Provider()) { entry in Panel(entry: entry) }
      .configurationDisplayName("Actions")
      .description("Record your actions right here. Set them up in Vox Settings.")
      .supportedFamilies([.systemSmall, .systemMedium])
      .contentMarginsDisabled()
  }
}
