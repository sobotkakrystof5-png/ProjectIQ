import Foundation

/// Co se stane s hotovým přepisem (volba v Nastavení › Diktování).
public enum AfterDictation: String, CaseIterable, Identifiable, Sendable {
  /// Text se vloží tam, kde je kurzor (⌘V), a nad lištou na chvíli zůstane karta s přepisem
  /// a tlačítkem Zkopírovat. Výchozí (Kryštof 2026-11-30).
  case pasteAndShow = "paste_and_show"
  /// Text se jen vloží tam, kde je kurzor.
  case paste
  /// Přepis se ukáže v kartě nad lištou a zkopíruje se jedním tlačítkem. Nic se nevkládá.
  case showText = "show_text"

  public var id: String { rawValue }

  /// Vkládá se text do aplikace?
  public var pastes: Bool { self != .showText }

  /// Ukazuje se karta s přepisem?
  public var showsCard: Bool { self != .paste }

  /// Za kolik sekund karta sama zmizí; `nil` = zůstane do dalšího diktátu.
  public var cardHideAfter: TimeInterval? { self == .pasteAndShow ? 12 : nil }

  public var title: String {
    switch self {
    case .pasteAndShow: return "Vložit a ukázat přepis"
    case .paste: return "Jen vložit"
    case .showText: return "Jen ukázat přepis"
    }
  }

  public var detail: String {
    switch self {
    case .pasteAndShow: return "Text se vloží tam, kde je kurzor, a nad lištou ho můžete jedním tlačítkem zkopírovat."
    case .paste: return "Text se vloží tam, kde je kurzor. Nic dalšího se neukáže."
    case .showText: return "Přepis se ukáže nad lištou a zkopírujete ho jedním tlačítkem. Do aplikace se sám nevloží."
    }
  }
}
