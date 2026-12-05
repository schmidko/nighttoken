# MidnightBlox: Midnight Preview Network — Implementierungsauftrag

## Auftrag

Erweitere MidnightBlox um eine klar getrennte, **read-only** Midnight-Preview-Ansicht. Sie soll Entwicklern ermöglichen, Token-Studio-Deployments, unshielded Token-Transfers und Contract-Aktivität auf Preview zu prüfen, ohne eine eigene Preview-Node, einen eigenen Indexer oder Wallet-Schlüssel zu betreiben.

Die bestehende Mainnet-/Production-Implementierung darf dabei nicht beeinträchtigt werden.

## Produktziel

MidnightBlox soll eine Netzwerkumschaltung anbieten:

```text
Mainnet  |  Preview
```

Im Preview-Modus sehen Nutzer eindeutig, dass alle Daten aus dem öffentlichen Testnetz stammen und keine wirtschaftliche Bedeutung haben.

Primäre Anwendungsfälle:

- Contract-Adresse nach einem Token-Studio-Deploy öffnen und prüfen.
- Öffentliche Contract-Transaktionen und Transfers nachvollziehen.
- Unshielded Token-Aktivität und öffentliche Salden prüfen.
- Einen sicheren Explorer-Link für jede öffentliche Transaktion oder Adresse erzeugen.

## Nicht-Ziele

Nicht implementieren:

- Wallet-Verbindung, Signieren oder Transaktionen in MidnightBlox.
- Seed Phrases, private Keys, Viewing Keys oder Proof-Daten.
- Eine eigene Preview-Node, einen eigenen Indexer oder einen lokalen Proof-Server.
- Shielded-Balances, shielded Transfer-Details oder sonstige private Daten.
- Mainnet- und Preview-Daten in einer gemeinsamen Datenbanktabelle ohne Netzwerk-ID.

Token Studio bleibt für Wallet-Aktionen, Contract-Aufrufe und Proof-Erzeugung zuständig. MidnightBlox bleibt Explorer und Read-only-Kontrollwerkzeug.

## Netzwerk-Konfiguration

### Mainnet

Die vorhandene Mainnet-Konfiguration bleibt unverändert.

### Preview

Verwende die offiziellen öffentlichen Preview-Endpunkte:

```text
RPC HTTP:       https://rpc.preview.midnight.network
RPC WebSocket:  wss://rpc.preview.midnight.network
Indexer GraphQL:https://indexer.preview.midnight.network/api/v4/graphql
Indexer WS:     wss://indexer.preview.midnight.network/api/v4/graphql/ws
Explorer:       https://preview.midnightexplorer.com
```

Preview benötigt nach aktuellem Stand keinen Blockfrost-Projekt-Token. Falls sich das ändert, dürfen Zugangsdaten ausschließlich serverseitig konfiguriert werden; sie dürfen nie an den Browser ausgeliefert werden.

Quelle: <https://docs.midnight.network/relnotes/network>

## Architektur

```text
Browser
  │
  ▼
MidnightBlox UI
  │
  ▼
Backend / BFF von MidnightBlox
  │                  │
  │                  ├── Mainnet Provider (bestehend)
  │                  └── Preview RPC + Preview Indexer
  ▼
Netzwerk-normalisierte Read Models
```

### Grundregeln

1. Jede Anfrage, jedes Cache-Objekt und jedes persistierte Read Model enthält eine explizite `networkId`.
2. Es gibt keine implizite Default-Route auf Mainnet, wenn der Nutzer Preview ausgewählt hat.
3. Netzwerk-IDs müssen strikt validiert werden. Zulässig in diesem Schritt: `mainnet`, `preview`.
4. URL-Parameter, RPC-Antworten und Indexer-Daten sind untrusted input und müssen validiert sowie begrenzt werden.
5. Browser ruft nach Möglichkeit ausschließlich MidnightBlox-Endpoints auf; keine Tokens, interne Provider-Details oder CORS-Probleme im Client.

## Datenmodell

Alle folgenden Entitäten müssen eine Netzwerkdimension haben:

```ts
type NetworkId = "mainnet" | "preview";

type NetworkScoped<T> = T & {
  networkId: NetworkId;
  observedAt: string;
};
```

Erforderliche Schlüssel:

```text
networkId + transactionHash
networkId + contractAddress
networkId + address
networkId + blockHeight
```

Niemals nur `transactionHash`, `address` oder `contractAddress` als globalen Schlüssel verwenden.

## UI-Anforderungen

### Netzwerkumschalter

- Permanent sichtbarer Umschalter in Header oder globaler Navigation.
- Auswahl wird in der URL und lokal gespeichert, z. B. `?network=preview`.
- Beim Umschalten werden Daten, Caches und Pagination zurückgesetzt.
- Der aktive Wert ist immer sichtbar.

### Preview-Hinweis

Wenn `network=preview`:

```text
PREVIEW TESTNET
Testdaten · keine wirtschaftliche Bedeutung · öffentliche Testnet-Daten
```

- Klar sichtbares, aber nicht störendes Banner.
- Andere Akzentfarbe als Mainnet.
- Alle Detailseiten zeigen zusätzlich ein `Preview`-Badge.

### Adressen und Transaktionen

- Unshielded Preview-Adressen mit `mn_addr_preview1...` akzeptieren.
- Mainnet-Adressen nicht als Preview-Adresse behandeln.
- Bei Netzwerk-/Adress-Präfix-Konflikt eine erklärende Fehlermeldung anzeigen.
- Externe Explorer-Links müssen immer das aktive Netzwerk verwenden.

Beispiele:

```text
Preview: mn_addr_preview1...
Preprod: mn_addr_preprod1...
Mainnet: mn_addr1...
```

### Token-Studio-Unterstützung

Ergänze, sofern die Indexer-Daten dies liefern:

- Contract-Detailseite mit Adresse, Deployment-Transaktion und Blockhöhe.
- Öffentliche Contract-Aktionen chronologisch.
- Öffentliche unshielded Token-Transfers mit Token-Color, Betrag, Sender und Empfänger.
- Copy-Buttons für Contract-Adresse, Transaktions-Hash und Token-Color.
- Direkter „Open in MidnightBlox Preview“-Link, den Token Studio später für Deploy-/Mint-Ergebnisse verwenden kann.

Keine Token-Metadaten aus untrusted Quellen als Wahrheit behandeln. Name/Symbol können zunächst als DApp-Metadaten erscheinen; die Token-Color und Contract-Adresse sind die technischen Identitäten.

## Backend-Endpunkte

Passe die Namen an die bestehende API-Konvention an. Alle Endpunkte benötigen `network` als validierten Parameter.

```text
GET /api/networks
GET /api/blocks?network=preview&cursor=...
GET /api/transactions/:hash?network=preview
GET /api/contracts/:address?network=preview
GET /api/addresses/:address?network=preview
GET /api/health?network=preview
```

### `/api/networks`

Gibt ausschließlich unterstützte Netzwerke und ihren Zustand zurück:

```json
{
  "networks": [
    { "id": "mainnet", "label": "Mainnet", "readOnly": true, "available": true },
    { "id": "preview", "label": "Preview", "readOnly": true, "available": true }
  ]
}
```

### Health Check

- Timeouts kurz halten.
- RPC und Indexer getrennt prüfen.
- Fehlermeldungen normalisieren; keine interne URL, Secrets oder Stack Traces an den Browser senden.
- Bei Provider-Ausfall den letzten erfolgreichen Cache-Stand mit Zeitstempel darstellen.

## Caching und Robustheit

- Caches immer mit `networkId` namespacen.
- Blocks/Transaktionen kurz cachen; die aktuellsten Blöcke mit niedriger TTL.
- Contract-/Adressdetails cachen, aber bei Nachfrage refreshbar machen.
- Pagination muss Netzwerkwechsel erkennen und abbrechen.
- Provider-Timeouts, 429 und 5xx behandeln.
- Keine automatische Wiederholung von schreibenden Requests; dieses Modul macht ohnehin keine schreibenden Requests.

## Sicherheit

Folgende Daten dürfen niemals gespeichert, geloggt oder angezeigt werden:

- Seed Phrases oder Private Keys
- Shielded encryption secret keys / Viewing Keys
- Proof-Witness-Daten
- Signierte, noch nicht veröffentlichte Transaktionen
- Blockfrost-Projekt-Tokens oder andere Provider-Credentials

Wenn ein Nutzer eine shielded Adresse oder eine DUST-Adresse einfügt, zeige nur eine hilfreiche Erklärung:

```text
Diese Ansicht unterstützt ausschließlich öffentliche unshielded Daten.
```

Kein Versuch, private Daten zu dekodieren oder zu erraten.

## Implementierungsreihenfolge

1. Bestehende Provider-Abstraktion prüfen und einen `PreviewProvider` ergänzen.
2. Netzwerk-Registry mit strengem Typ `mainnet | preview` einführen.
3. Netzwerkumschalter, URL-Persistenz und Preview-Banner implementieren.
4. Alle bestehenden Read-Queries mit `networkId` versehen.
5. Caches und Datenbank-Schlüssel netzwerkfähig machen.
6. Preview Health Check implementieren.
7. Block- und Transaktionsansichten auf Preview testen.
8. Contract- und Adressdetails für unshielded Daten ergänzen.
9. Token-Studio-Deeplink-Format dokumentieren und implementieren.
10. Mainnet-Regressionsprüfung durchführen.

## Akzeptanzkriterien

Die Implementierung ist fertig, wenn:

- Mainnet und Preview im UI eindeutig auswählbar sind.
- Preview-Auswahl einen Browser-Reload überlebt und in der URL abbildbar ist.
- Preview-Requests nur die Preview-Provider verwenden.
- Mainnet-Caches und Preview-Caches niemals Daten vermischen.
- Eine `mn_addr_preview1...`-Adresse als Preview behandelt wird.
- Eine Mainnet-Adresse bei gewähltem Preview nicht falsch aufgelöst wird.
- Provider-Ausfälle eine lesbare, nicht-sensitive Fehlermeldung ergeben.
- Ein Preview-Contract und seine öffentliche Deployment-Transaktion auffindbar sind.
- Mainnet-Funktionen nach der Erweiterung unverändert funktionieren.
- Lint, Typecheck und die vorhandene Test-Suite erfolgreich laufen.

## Tests

Mindestens implementieren:

```text
Unit:
- network registry rejects unknown IDs
- provider URLs are selected per network
- cache keys differ between mainnet and preview
- address prefix validation distinguishes mainnet / preview / preprod

Integration:
- switch mainnet → preview resets query state
- a Preview transaction detail query never uses Mainnet provider
- provider timeout results in a sanitized error

Regression:
- existing Mainnet block, transaction, address and contract pages still work
```

## Übergabe an Token Studio

Das finale Deep-Link-Format soll nach Abstimmung verwendet werden:

```text
https://<midnightblox-host>/contracts/<contract-address>?network=preview
https://<midnightblox-host>/transactions/<transaction-hash>?network=preview
```

Token Studio darf diese Links nur nach bestätigter Transaktion anzeigen und muss sie stets mit der tatsächlichen Netzwerk-ID erzeugen.

## Referenzen

- Öffentliche Preview-Endpunkte: <https://docs.midnight.network/relnotes/network>
- Token-/Contract-Modell: <https://docs.midnight.network/tokens/overview>
- Unshielded Token-Tutorial: <https://docs.midnight.network/tokens/unshielded-token>
- Aktuelle Toolchain-/Netzwerk-Kompatibilität vor Beginn erneut prüfen.
