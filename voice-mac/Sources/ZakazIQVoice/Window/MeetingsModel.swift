import AppKit
import Combine
import ZakazIQVoiceCore

/// Záložka Schůzky v okně (R-151): seznam schůzek ze serveru, přepis, shrnutí od AI,
/// kontrola obou stran a přiřazení ke kontaktu (průvodce první schůzkou).
@MainActor
final class MeetingsModel: ObservableObject {
  @Published private(set) var list: [MeetingListItemDTO] = []
  @Published private(set) var selected: MeetingDetailDTO?
  @Published private(set) var selectedId: String?
  @Published private(set) var loading = false
  @Published private(set) var summarizing = false
  @Published private(set) var error: String?
  /// Stav nahrávání (zrcadlí `MeetingController`).
  @Published var recording = false
  @Published var finishing = false
  @Published var elapsed: TimeInterval = 0
  /// Kam hraje zvuk běžící schůzky (zrcadlí `MeetingController.route`).
  @Published var route: OutputRoute = .unknown
  /// Kontrola před schůzkou: kam to hraje teď a co víme o nahrávání zvuku systému.
  @Published private(set) var idleRoute: OutputRoute = .unknown
  @Published private(set) var systemAudio: SystemAudioCheck?

  /// Přiřazení ke kontaktu: návrh z kalendáře a výsledky hledání.
  @Published private(set) var contacts: MeetingContactsDTO?
  @Published private(set) var assigning = false
  /// Starší server přiřazení z Macu neumí: zbude odkaz do adminu.
  @Published private(set) var contactsUnavailable = false
  /// Na co odpověděl poslední výsledek hledání (prázdný výsledek ukázat až k aktuálnímu dotazu).
  @Published private(set) var searchedQuery = ""
  /// Pole hledání. Hledá se jen při psaní, ne když dotaz vynuluje kód (`setQueryQuietly`).
  @Published var contactQuery = "" {
    didSet { if contactQuery != oldValue, !quietQuery { scheduleContactSearch() } }
  }
  private var searchTask: Task<Void, Never>?
  private var quietQuery = false

  private func setQueryQuietly(_ value: String) {
    searchTask?.cancel()
    quietQuery = true
    contactQuery = value
    quietQuery = false
  }

  /// Zpráva klientovi (e-mail, WhatsApp): předvyplní se ze shrnutí, jde přepsat.
  @Published var shareTo = ""
  @Published var shareSubject = ""
  @Published var shareBody = ""
  @Published var sharePdf = true
  @Published private(set) var sending = false
  /// Ke kterému shrnutí patří rozepsaná zpráva (nové shrnutí ji předvyplní znovu).
  private var shareSource: String?
  private var pendingTask: Task<Void, Never>?

  var startMeeting: (() -> Void)?
  var stopMeeting: (() -> Void)?
  /// Krátká hláška dole v okně.
  var toast: ((String) -> Void)?

  private let prefs: Preferences
  private let store: SecretStore

  init(prefs: Preferences = Preferences(), store: SecretStore = KeychainSecretStore()) {
    self.prefs = prefs
    self.store = store
  }

  private func api() -> VoiceAPI? {
    guard let key = (try? store.read()) ?? nil else { return nil }
    return VoiceAPI(base: prefs.serverAddress, key: key)
  }

  func refresh() async {
    if isDemo { return }
    updatePreflight()
    guard let api = api() else {
      error = "Chybí klíč zařízení. Vložte ho v Nastavení."
      return
    }
    loading = true
    defer { loading = false }
    switch await api.meetings() {
    case .success(let items):
      list = items
      error = nil
      if let id = selectedId ?? items.first?.id { await select(id) }
    case .failure(let err):
      error = VoiceMessages.text(for: err)
    }
  }

  func select(_ id: String) async {
    if isDemo { return }
    let changed = id != selected?.id
    selectedId = id
    if changed {
      contacts = nil
      setQueryQuietly("")
    }
    guard let api = api() else { return }
    switch await api.meeting(id: id) {
    case .success(let detail):
      apply(detail)
      error = nil
      if changed || contacts == nil { await loadContacts(query: "") }
    case .failure(let err):
      error = VoiceMessages.text(for: err)
    }
  }

  /// Nová podoba schůzky: předvyplnit zprávu klientovi a hlídat, jestli se shrnutí ještě připravuje.
  private func apply(_ detail: MeetingDetailDTO) {
    selected = detail
    let source = detail.share.map { "\(detail.id)|\($0.subject)|\($0.body)" }
    if source != shareSource {
      shareSource = source
      shareTo = detail.contactEmail ?? ""
      shareSubject = detail.share?.subject ?? ""
      shareBody = detail.share?.body ?? ""
      sharePdf = true
    } else if shareTo.isEmpty, let email = detail.contactEmail {
      shareTo = email
    }
    watchPending(detail)
  }

  /// Shrnutí dělá server sám po konci schůzky: dokud ho nemá, podívat se každých 8 s (nejvýš 10 min).
  private func watchPending(_ detail: MeetingDetailDTO) {
    guard detail.summaryPending == true, !isDemo else {
      pendingTask?.cancel()
      pendingTask = nil
      return
    }
    if pendingTask != nil { return }
    let id = detail.id
    pendingTask = Task { [weak self] in
      for _ in 0..<75 {
        try? await Task.sleep(for: .seconds(8))
        guard !Task.isCancelled, let self, self.selectedId == id, let api = self.api() else { break }
        guard case .success(let fresh) = await api.meeting(id: id), self.selectedId == id else { continue }
        if fresh.summaryPending != true {
          self.pendingTask = nil
          self.apply(fresh)
          if fresh.summary != nil { self.toast?("Shrnutí a zpráva pro klienta jsou připravené") }
          if case .success(let items) = await api.meetings() { self.list = items }
          return
        }
      }
      self?.pendingTask = nil
    }
  }

  // MARK: Zpráva klientovi

  var canSendEmail: Bool {
    !sending && MeetingShareText.looksLikeEmail(shareTo)
      && !shareSubject.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
      && !shareBody.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
  }

  func sendEmail() async {
    guard let id = selectedId, let api = api(), canSendEmail else { return }
    sending = true
    error = nil
    defer { sending = false }
    let to = shareTo.trimmingCharacters(in: .whitespacesAndNewlines)
    switch await api.sendMeetingSummary(id: id, to: to, subject: shareSubject, text: shareBody, pdf: sharePdf) {
    case .success(let detail):
      if selectedId == id { apply(detail) }
      toast?("Shrnutí odešlo na \(to)")
    case .failure(let err):
      if selectedId == id { error = Self.sendError(err) }
    }
  }

  static func sendError(_ error: VoiceError) -> String {
    if case .server(let code, _) = error {
      switch code {
      case "MAIL_NOT_CONFIGURED": return "Na serveru nejsou nastavené e-maily."
      case "NO_SUMMARY": return "Schůzka zatím nemá shrnutí."
      case "PDF_FAILED": return "PDF se nepovedlo připravit, e-mail neodešel. Zkuste to znovu, nebo bez PDF."
      case "SEND_FAILED": return "E-mail se nepodařilo odeslat. Zkuste to prosím znovu."
      case "INVALID_BODY": return "Zkontrolujte adresu, předmět a text zprávy."
      default: break
      }
    }
    return VoiceMessages.text(for: error)
  }

  func copyForWhatsApp() {
    copy(MeetingShareText.whatsapp(shareBody))
  }

  var whatsappURL: URL? {
    MeetingShareText.whatsappURL(digits: selected?.contactWhatsapp, text: shareBody)
  }

  func openWhatsApp() {
    if let url = whatsappURL { NSWorkspace.shared.open(url) }
  }

  // MARK: Kontrola

  func updatePreflight() {
    idleRoute = AudioOutput.currentRoute()
    systemAudio = prefs.systemAudioCheck
  }

  /// Věty pod „Začít schůzku": sluchátka a povolení zvuku systému (průvodce první schůzkou).
  var preflight: [(text: String, action: MeetingCheck.Action?)] {
    var notes: [(String, MeetingCheck.Action?)] = []
    if idleRoute == .speakers {
      notes.append(("Teď to hraje z reproduktorů. Se sluchátky bude přepis přesnější.", nil))
    }
    switch systemAudio?.heard {
    case .none:
      notes.append(("Při první schůzce se macOS zeptá na nahrávání zvuku systému. Povolte ho, jinak se druhá strana nenahraje.", nil))
    case .some(false):
      notes.append(("Při poslední schůzce byl zvuk počítače potichu. Povolte ZakazIQ Voice nahrávání zvuku systému.", .openSystemAudioSettings))
    case .some(true):
      break
    }
    return notes
  }

  /// Slyšel Mac obě strany? U schůzek nahraných tímhle Macem ví i výstup a zvuk počítače.
  func check(for meeting: MeetingDetailDTO) -> MeetingCheck {
    meeting.evaluateCheck(note: isDemo ? demoNote : prefs.meetingNote(id: meeting.id))
  }

  // Ladicí snímek okna (`BarSnapshot`): bez sítě a bez zápisu do nastavení.
  private(set) var isDemo = false
  private var demoNote: MeetingRecordingNote?

  #if DEBUG
  func applyDemo(
    detail: MeetingDetailDTO, contacts: MeetingContactsDTO, note: MeetingRecordingNote?, query: String = "",
    idleRoute: OutputRoute = .unknown, systemAudio: SystemAudioCheck? = nil
  ) {
    isDemo = true
    self.idleRoute = idleRoute
    self.systemAudio = systemAudio
    demoNote = note
    apply(detail)
    selectedId = detail.id
    self.contacts = contacts
    setQueryQuietly(query)
    searchedQuery = query
  }
  #endif

  func open(_ action: MeetingCheck.Action) {
    SystemSettingsLink.open(action)
  }

  // MARK: Kontakt

  private func loadContacts(query: String) async {
    guard let id = selectedId, let api = api() else { return }
    switch await api.meetingContacts(id: id, query: query) {
    case .success(let value):
      guard id == selectedId else { return }
      contacts = value
      searchedQuery = query.trimmingCharacters(in: .whitespacesAndNewlines)
      contactsUnavailable = false
    case .failure(let err):
      // 404 bez kódu ZakazIQ = server ten vstup ještě nemá.
      if case .unexpectedResponse = err { contactsUnavailable = true }
    }
  }

  private func scheduleContactSearch() {
    searchTask?.cancel()
    let query = contactQuery
    searchTask = Task { [weak self] in
      try? await Task.sleep(for: .milliseconds(300))
      guard !Task.isCancelled else { return }
      await self?.loadContacts(query: query)
    }
  }

  /// Přiřadí schůzku ke kontaktu, `nil` ji odpojí. Druhá strana se pak v přepisu jmenuje podle kontaktu.
  func assign(_ contact: MeetingContactDTO?) async {
    guard let id = selectedId, let api = api() else { return }
    assigning = true
    defer { assigning = false }
    switch await api.setMeetingContact(id: id, contactId: contact?.id) {
    case .success(let detail):
      apply(detail)
      error = nil
      setQueryQuietly("")
      toast?(contact.map { "Schůzka patří ke kontaktu \($0.name)" } ?? "Schůzka je bez kontaktu")
      if case .success(let items) = await api.meetings() { list = items }
    case .failure(let err):
      if case .server("CONTACT_NOT_FOUND", _) = err {
        error = "Kontakt se nenašel, zkuste ho vyhledat znovu."
      } else {
        error = VoiceMessages.text(for: err)
      }
    }
  }

  /// Po konci schůzky: otevřít ji a načíst seznam znovu.
  func show(_ id: String) {
    selectedId = id
    Task { await refresh() }
  }

  func summarize() async {
    guard let id = selectedId, let api = api(), !summarizing else { return }
    summarizing = true
    error = nil
    defer { summarizing = false }
    var result = await api.summarizeMeeting(id: id)
    // Výpadek spojení nebo časový limit: server shrnutí mohl dodělat a uložit, jen odpověď
    // nedorazila. Napřed se podívat, jestli už není hotové, pak jednou zkusit znovu.
    if case .failure(let err) = result, Self.shouldRecheckSummary(err) {
      if case .success(let detail) = await api.meeting(id: id), detail.summary != nil, detail.summary != selected?.summary {
        result = .success(detail)
      } else {
        result = await api.summarizeMeeting(id: id)
      }
    }
    switch result {
    case .success(let detail):
      // Mezitím se mohla vybrat jiná schůzka: shrnutí patří té, o kterou se žádalo.
      if selectedId == id { apply(detail) }
      error = nil
      Task { await refreshListOnly(keep: 0) }
    case .failure(let err):
      // Dřívější shrnutí zůstává vidět, jen přibude věta, co se nepovedlo.
      if selectedId == id { error = Self.summaryError(err) }
    }
  }

  /// Chyby spojení, po kterých má smysl zkontrolovat server a zkusit znovu. Selhání modelu
  /// (`SUMMARY_*`) server už zkusil dvakrát, třetí a čtvrtý pokus by jen stál peníze.
  static func shouldRecheckSummary(_ error: VoiceError) -> Bool {
    if case .server(let code, _) = error, code.hasPrefix("SUMMARY_") { return false }
    return error.isRetryable
  }

  private func refreshListOnly(keep _: Int) async {
    if case .success(let items) = await api()?.meetings() { list = items }
  }

  static func summaryError(_ error: VoiceError) -> String {
    if case .server(let code, _) = error {
      switch code {
      case "SUMMARY_NOT_CONFIGURED": return "Na serveru chybí nastavení AI."
      case "SUMMARY_EMPTY": return "Schůzka zatím nemá přepis, není co shrnout."
      case "SUMMARY_REFUSED": return "Model shrnutí odmítl. Zkuste to znovu, nebo přepis zkopírujte."
      case "SUMMARY_TRUNCATED", "SUMMARY_FAILED": return "Shrnutí se nepodařilo. Zkuste to prosím znovu."
      default: break
      }
    }
    return VoiceMessages.text(for: error)
  }

  func copy(_ text: String) {
    let board = NSPasteboard.general
    board.clearContents()
    board.setString(text, forType: .string)
    toast?(VoiceMessages.copied)
  }

  func openInAdmin() {
    guard let id = selectedId else { return }
    var components = URLComponents(url: prefs.serverAddress.appendingPathComponent("dashboard/schuzky"), resolvingAgainstBaseURL: false)
    components?.queryItems = [URLQueryItem(name: "schuzka", value: id)]
    if let url = components?.url { NSWorkspace.shared.open(url) }
  }
}
