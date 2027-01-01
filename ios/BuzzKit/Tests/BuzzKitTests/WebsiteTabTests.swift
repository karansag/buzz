import Foundation
import Testing
@testable import BuzzKit

@Test func aTabOnlyOpensTheSelectedDashboardPage() throws {
    let address = try HubAddress("https://hub.example:8443")
    let names = ["garden", "sun-2"]
    let tab = try #require(WebsiteTab(hub: address, name: "sun-2", available: names))
    #expect(tab.url.absoluteString == "https://hub.example:8443/#/alone/sun-2")
    #expect(tab.permitsMain(tab.url))
    #expect(tab.permitsResponse(address.url.appendingPathComponent("")))
    for path in ["/", "/#/alone/garden", "/#/agent/sun-2", "/tabs/sun-2/", "/?extra#/alone/sun-2"] {
        let target = try #require(URL(string: address.url.absoluteString + path))
        #expect(!tab.permitsMain(target))
        if path != "/" { #expect(!tab.permitsResponse(target)) }
    }
    #expect(WebsiteTab(hub: address, name: "gone", available: names) == nil)
    for wrong in ["", "-first", "a/b", "a?", "a#", "a%20", "A", "a\n", String(repeating: "a", count: 25)] {
        #expect(WebsiteTab(hub: address, name: wrong, available: [wrong]) == nil)
    }
    let local = try HubAddress("http://localhost")
    #expect(WebsiteTab(hub: local, name: "garden", available: names) == nil)
}

@Test func externalLinksExcludeTheHubAndOtherApps() throws {
    let tab = try #require(WebsiteTab(hub: here, name: "garden", available: ["garden"]))
    for address in ["https://hub.example/tabs/garden/", "https://HUB.example.:443/", "http://hub.example:9000/",
                    "https://user@elsewhere.example/", "mailto:test@example.org", "tel:123", "about:blank", "file:///example"] {
        #expect(!tab.permitsExternal(try #require(URL(string: address))))
    }
    #expect(tab.permitsExternal(try #require(URL(string: "https://docs.example/a"))))
}
