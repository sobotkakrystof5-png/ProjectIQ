import Foundation
import Testing
@testable import ZakazIQVoiceCore

@Suite("Schůzka: zpráva klientovi")
struct MeetingShareTests {
  @Test("WhatsApp: text s podpisem a celý zakódovaný v odkazu")
  func whatsapp() throws {
    #expect(MeetingShareText.whatsapp("  Dobrý den,\n\ndíky.  ") == "Dobrý den,\n\ndíky.\n\nKryštof")
    let url = try #require(MeetingShareText.whatsappURL(digits: "420777123456", text: "Cena 20 000 & záloha = 30 % + DPH?"))
    #expect(url.host == "wa.me")
    #expect(url.path == "/420777123456")
    let query = try #require(url.query(percentEncoded: true))
    #expect(!query.contains("&"))
    #expect(!query.contains("+"))
    let decoded = try #require(URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first?.value)
    #expect(decoded == "Cena 20 000 & záloha = 30 % + DPH?\n\nKryštof")
  }

  @Test("WhatsApp bez čísla nebo s nečíslem nic neotevře")
  func whatsappNoNumber() {
    #expect(MeetingShareText.whatsappURL(digits: nil, text: "x") == nil)
    #expect(MeetingShareText.whatsappURL(digits: "", text: "x") == nil)
    #expect(MeetingShareText.whatsappURL(digits: "420x", text: "x") == nil)
    #expect(MeetingShareText.whatsappURL(digits: "4207771/../a", text: "x") == nil)
  }

  @Test("kontrola e-mailu před odesláním")
  func email() {
    #expect(MeetingShareText.looksLikeEmail("klient@firma.cz"))
    #expect(MeetingShareText.looksLikeEmail(" klient@firma.cz "))
    #expect(!MeetingShareText.looksLikeEmail("klient@firma"))
    #expect(!MeetingShareText.looksLikeEmail("@firma.cz"))
    #expect(!MeetingShareText.looksLikeEmail("kli ent@firma.cz"))
    #expect(!MeetingShareText.looksLikeEmail(""))
  }

  @Test("schůzka ze serveru s předvyplněnou zprávou i bez ní (starší server)")
  func decode() throws {
    let base = """
    "id":"a","title":null,"startedAt":"2026-11-30T10:00:00.000Z","durationMs":60000,"status":"done","appName":null,
    "contactId":null,"contactName":null,"words":120,"blocks":[],"transcript":"","summary":null,"summaryText":null,"failedTurns":0
    """
    let old = try JSONDecoder().decode(MeetingDetailDTO.self, from: Data("{\(base)}".utf8))
    #expect(old.share == nil && old.summaryPending == nil && old.shares == nil)
    let fresh = try JSONDecoder().decode(MeetingDetailDTO.self, from: Data("""
    {\(base),"contactEmail":"k@f.cz","contactPhone":"+420777123456","contactWhatsapp":"420777123456",
     "share":{"subject":"Shrnutí naší schůzky 30. 11. 2026","body":"Dobrý den"},
     "shares":[{"at":"2026-11-30T11:00:00.000Z","to":"k@f.cz","pdf":true}],"summaryPending":true}
    """.utf8))
    #expect(fresh.share?.body == "Dobrý den")
    #expect(fresh.shares?.first?.pdf == true)
    #expect(fresh.summaryPending == true)
    #expect(fresh.contactWhatsapp == "420777123456")
  }
}
