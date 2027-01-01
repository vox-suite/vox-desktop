import WidgetKit

@_cdecl("vox_refresh_actions")
public func refreshActions() {
  if #available(macOS 14, *) {
    WidgetCenter.shared.reloadTimelines(ofKind: "com.voxagent.desktop.kram")
  }
}
