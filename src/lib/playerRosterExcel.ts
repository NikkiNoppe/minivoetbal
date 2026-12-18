function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i += 1) {
    crc ^= data[i];
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function textBytes(value: string): Uint8Array {
  return new TextEncoder().encode(value);
}

/** ZIP met opslag zonder compressie. Excel opent dit als xlsx. */
function zipStored(files: Record<string, Uint8Array>): Uint8Array {
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;

  for (const [name, data] of Object.entries(files)) {
    const nameBytes = textBytes(name);
    const crc = crc32(data);
    const local = new Uint8Array(30 + nameBytes.length + data.length);
    const view = new DataView(local.buffer);
    view.setUint32(0, 0x04034b50, true);
    view.setUint16(4, 20, true);
    view.setUint16(8, 0, true);
    view.setUint32(14, crc, true);
    view.setUint32(18, data.length, true);
    view.setUint32(22, data.length, true);
    view.setUint16(26, nameBytes.length, true);
    local.set(nameBytes, 30);
    local.set(data, 30 + nameBytes.length);
    locals.push(local);

    const central = new Uint8Array(46 + nameBytes.length);
    const centralView = new DataView(central.buffer);
    centralView.setUint32(0, 0x02014b50, true);
    centralView.setUint16(4, 20, true);
    centralView.setUint16(6, 20, true);
    centralView.setUint32(16, crc, true);
    centralView.setUint32(20, data.length, true);
    centralView.setUint32(24, data.length, true);
    centralView.setUint16(28, nameBytes.length, true);
    centralView.setUint32(42, offset, true);
    central.set(nameBytes, 46);
    centrals.push(central);
    offset += local.length;
  }

  const centralSize = centrals.reduce((sum, part) => sum + part.length, 0);
  const end = new Uint8Array(22);
  const endView = new DataView(end.buffer);
  endView.setUint32(0, 0x06054b50, true);
  endView.setUint16(8, centrals.length, true);
  endView.setUint16(10, centrals.length, true);
  endView.setUint32(12, centralSize, true);
  endView.setUint32(16, offset, true);

  const total = offset + centralSize + end.length;
  const out = new Uint8Array(total);
  let cursor = 0;
  for (const part of [...locals, ...centrals, end]) {
    out.set(part, cursor);
    cursor += part.length;
  }
  return out;
}

function xmlEscape(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function columnName(index: number): string {
  let n = index + 1;
  let name = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    name = String.fromCharCode(65 + rem) + name;
    n = Math.floor((n - 1) / 26);
  }
  return name;
}

const NEUTRAL = "1E293B";
const INK = "1E293B";

export type RosterExportPlayer = {
  playerId: number;
  firstName: string;
  lastName: string;
  birthDate: string;
  registeredOn: string | null;
  registeredKnown: boolean;
  teamSince: string | null;
  teamSinceKnown: boolean;
  matchesPlayed: number;
  yellowCards: number;
  redCards: number;
  suspendedMatchesRemaining: number;
};

export type RosterExportTeam = {
  teamId: number | null;
  teamName: string;
  clubColors: string | null;
  players: RosterExportPlayer[];
};

export type RosterExportEvent = {
  occurredAt: string;
  eventType: string;
  firstName: string;
  lastName: string;
  birthDate: string;
  fromTeamName: string | null;
  teamName: string | null;
  note: string | null;
};

export type RosterExportPayload = {
  error?: string;
  teams: RosterExportTeam[];
  events: RosterExportEvent[];
};

const PLAYER_HEADERS = [
  "Achternaam",
  "Voornaam",
  "Geboortedatum",
  "Eerste inschrijving",
  "Bij deze ploeg sinds",
  "Gespeelde wedstrijden",
  "Gele kaarten",
  "Rode kaarten",
  "Open schorsing",
] as const;

const EVENT_LABELS: Record<string, string> = {
  registered: "Ingeschreven",
  transferred: "Ploegwissel",
  deregistered: "Uitgeschreven",
  details_updated: "Gegevens gewijzigd",
};

type SheetSpec = {
  name: string;
  tabColor: string;
  xml: string;
};

type StyleBook = {
  fills: string[];
  xfs: string[];
};

function luminance(hex: string): number {
  const r = parseInt(hex.slice(0, 2), 16);
  const g = parseInt(hex.slice(2, 4), 16);
  const b = parseInt(hex.slice(4, 6), 16);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

function fontOn(hex: string): "white" | "ink" {
  return luminance(hex) > 0.6 ? "ink" : "white";
}

/** Clubkleuren zoals op de site: "blauw-#0072b9" of "geel zwart-#ffff00-#000000". */
export function parseClubColors(clubColors: string | null | undefined): {
  name: string;
  hexes: string[];
} {
  if (!clubColors) return { name: "", hexes: [] };
  const nameParts: string[] = [];
  const hexes: string[] = [];
  for (const part of clubColors.split("-").map((item) => item.trim()).filter(Boolean)) {
    const match = part.match(/^#([0-9A-Fa-f]{6})$/);
    if (match) hexes.push(match[1].toUpperCase());
    else nameParts.push(part);
  }
  return { name: nameParts.join(" ").trim(), hexes };
}

function uniqueSheetName(raw: string, used: Set<string>): string {
  const forbidden = new Set(["\\", "/", "?", "*", "[", "]", ":"]);
  const cleaned =
    [...raw]
      .map((char) => (forbidden.has(char) ? " " : char))
      .join("")
      .replace(/\s+/g, " ")
      .trim() || "Ploeg";
  const base = cleaned.slice(0, 31);
  let candidate = base;
  let n = 2;
  while (used.has(candidate.toLocaleLowerCase("nl"))) {
    const suffix = ` ${n}`;
    candidate = `${base.slice(0, 31 - suffix.length)}${suffix}`;
    n += 1;
  }
  used.add(candidate.toLocaleLowerCase("nl"));
  return candidate;
}

function knownDate(value: string | null, known: boolean, formatDate: (value: string) => string): string {
  if (!known || !value) return "Onbekend";
  return formatDate(value);
}

function textCell(ref: string, value: string, style: number): string {
  return `<c r="${ref}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${xmlEscape(value)}</t></is></c>`;
}

function numberCell(ref: string, value: number, style: number): string {
  return `<c r="${ref}" s="${style}"><v>${value}</v></c>`;
}

function createStyleBook(): { book: StyleBook; idFor: (hex: string, kind: "title" | "header") => number } {
  const book: StyleBook = { fills: [], xfs: [] };
  const cache = new Map<string, number>();

  const ensureFill = (hex: string) => {
    const existing = book.fills.indexOf(hex);
    if (existing >= 0) return existing + 2;
    book.fills.push(hex);
    return book.fills.length + 1;
  };

  book.xfs.push(`<xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>`);
  book.xfs.push(
    `<xf numFmtId="0" fontId="0" fillId="0" borderId="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>`,
  );
  book.xfs.push(
    `<xf numFmtId="1" fontId="0" fillId="0" borderId="1" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>`,
  );
  book.xfs.push(
    `<xf numFmtId="0" fontId="5" fillId="0" borderId="0" applyFont="1" applyAlignment="1"><alignment wrapText="1" vertical="center"/></xf>`,
  );

  const idFor = (hex: string, kind: "title" | "header") => {
    const key = `${kind}:${hex}`;
    const cached = cache.get(key);
    if (cached !== undefined) return cached;
    const fillId = ensureFill(hex);
    const light = fontOn(hex) === "white";
    const fontId = kind === "title" ? (light ? 3 : 4) : light ? 1 : 2;
    const xf = `<xf numFmtId="0" fontId="${fontId}" fillId="${fillId}" borderId="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>`;
    book.xfs.push(xf);
    const id = book.xfs.length - 1;
    cache.set(key, id);
    return id;
  };

  return { book, idFor };
}

function stylesXml(book: StyleBook): string {
  const fills = book.fills
    .map(
      (hex) =>
        `<fill><patternFill patternType="solid"><fgColor rgb="FF${hex}"/><bgColor rgb="FF${hex}"/></patternFill></fill>`,
    )
    .join("");
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="6">
    <font><sz val="11"/><name val="Calibri"/></font>
    <font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
    <font><b/><sz val="11"/><color rgb="FF${INK}"/><name val="Calibri"/></font>
    <font><b/><sz val="16"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
    <font><b/><sz val="16"/><color rgb="FF${INK}"/><name val="Calibri"/></font>
    <font><sz val="11"/><color rgb="FF475569"/><name val="Calibri"/></font>
  </fonts>
  <fills count="${book.fills.length + 2}">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    ${fills}
  </fills>
  <borders count="2">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border>
      <left style="thin"><color rgb="FFCBD5E1"/></left>
      <right style="thin"><color rgb="FFCBD5E1"/></right>
      <top style="thin"><color rgb="FFCBD5E1"/></top>
      <bottom style="thin"><color rgb="FFCBD5E1"/></bottom>
      <diagonal/>
    </border>
  </borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="${book.xfs.length}">${book.xfs.join("")}</cellXfs>
</styleSheet>`;
}

const BODY = 1;
const NUM = 2;
const NOTE = 3;

function cols(widths: number[]): string {
  return `<cols>${widths
    .map((width, index) => `<col min="${index + 1}" max="${index + 1}" width="${width}" customWidth="1"/>`)
    .join("")}</cols>`;
}

function sheetXml(options: {
  tabColor: string;
  freezeRow: number;
  filterRef: string | null;
  widths: number[];
  rows: string[];
  merges?: string[];
}): string {
  const filter = options.filterRef ? `<autoFilter ref="${options.filterRef}"/>` : "";
  const merge = options.merges?.length
    ? `<mergeCells count="${options.merges.length}">${options.merges
        .map((ref) => `<mergeCell ref="${ref}"/>`)
        .join("")}</mergeCells>`
    : "";
  const lastRow = options.rows.length;
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetPr><tabColor rgb="FF${options.tabColor}"/></sheetPr>
  <dimension ref="A1:${columnName(options.widths.length - 1)}${lastRow}"/>
  <sheetViews>
    <sheetView workbookViewId="0">
      <pane ySplit="${options.freezeRow}" topLeftCell="A${options.freezeRow + 1}" activePane="bottomLeft" state="frozen"/>
    </sheetView>
  </sheetViews>
  <sheetFormatPr defaultRowHeight="18"/>
  ${cols(options.widths)}
  <sheetData>
    ${options.rows.join("")}
  </sheetData>
  ${filter}
  ${merge}
</worksheet>`;
}

function row(index: number, cells: string, height?: number): string {
  const ht = height ? ` ht="${height}" customHeight="1"` : "";
  return `<row r="${index}"${ht}>${cells}</row>`;
}

function buildOverview(teams: RosterExportTeam[], events: RosterExportEvent[], style: (hex: string, kind: "title" | "header") => number): string {
  const title = style(NEUTRAL, "title");
  const header = style(NEUTRAL, "header");
  const headers = ["Ploeg", "Spelers", "Gespeelde wedstrijden", "Ploegwissels", "Uitgeschreven"];
  const headerCells = headers.map((label, index) => textCell(`${columnName(index)}3`, label, header)).join("");
  const sorted = [...teams].sort((a, b) => a.teamName.localeCompare(b.teamName, "nl", { sensitivity: "base" }));
  const body = sorted.map((team, index) => {
    const line = index + 4;
    const transfers = events.filter(
      (event) =>
        event.eventType === "transferred" &&
        (event.teamName === team.teamName || event.fromTeamName === team.teamName),
    ).length;
    const left = events.filter(
      (event) => event.eventType === "deregistered" && event.fromTeamName === team.teamName,
    ).length;
    const matches = team.players.reduce((sum, player) => sum + player.matchesPlayed, 0);
    const cells = [
      textCell(`A${line}`, team.teamName, BODY),
      numberCell(`B${line}`, team.players.length, NUM),
      numberCell(`C${line}`, matches, NUM),
      numberCell(`D${line}`, transfers, NUM),
      numberCell(`E${line}`, left, NUM),
    ].join("");
    return row(line, cells);
  });

  return sheetXml({
    tabColor: NEUTRAL,
    freezeRow: 3,
    filterRef: sorted.length > 0 ? `A3:E${sorted.length + 3}` : null,
    widths: [28, 14, 26, 16, 16],
    merges: ["A1:E1", "A2:E2"],
    rows: [
      row(1, textCell("A1", "Spelers per ploeg", title), 24),
      row(
        2,
        textCell(
          "A2",
          "Lopend seizoen. Eerste inschrijving is Onbekend voor spelers die al op de lijst stonden. Nieuwe inschrijvingen, uitschrijvingen en ploegwissels worden bijgehouden.",
          NOTE,
        ),
        32,
      ),
      row(3, headerCells, 20),
      ...body,
    ],
  });
}

function buildMutations(events: RosterExportEvent[], formatDate: (value: string) => string, style: (hex: string, kind: "title" | "header") => number): string {
  const title = style(NEUTRAL, "title");
  const header = style(NEUTRAL, "header");
  const headers = ["Datum", "Gebeurtenis", "Achternaam", "Voornaam", "Geboortedatum", "Van ploeg", "Naar ploeg", "Opmerking"];
  const headerCells = headers.map((label, index) => textCell(`${columnName(index)}3`, label, header)).join("");
  const body =
    events.length === 0
      ? [
          row(
            4,
            textCell(
              "A4",
              "Nog geen inschrijvingen, uitschrijvingen of ploegwissels met een gekende datum.",
              BODY,
            ),
          ),
        ]
      : events.map((event, index) => {
          const line = index + 4;
          const values = [
            formatDate(event.occurredAt),
            EVENT_LABELS[event.eventType] ?? event.eventType,
            event.lastName ?? "",
            event.firstName ?? "",
            event.birthDate ? formatDate(event.birthDate) : "",
            event.fromTeamName ?? "",
            event.teamName ?? "",
            event.note ?? "",
          ];
          const cells = values.map((value, column) => textCell(`${columnName(column)}${line}`, value, BODY)).join("");
          return row(line, cells);
        });

  return sheetXml({
    tabColor: NEUTRAL,
    freezeRow: 3,
    filterRef: events.length > 0 ? `A3:H${events.length + 3}` : null,
    widths: [14, 20, 22, 18, 16, 24, 24, 42],
    merges: ["A1:H1", "A2:H2"],
    rows: [
      row(1, textCell("A1", "Mutaties dit seizoen", title), 24),
      row(
        2,
        textCell(
          "A2",
          "Voor de verzekering: wie schreef in, wisselde van ploeg, werd uitgeschreven of kreeg andere persoonsgegevens.",
          NOTE,
        ),
        32,
      ),
      row(3, headerCells, 20),
      ...body,
    ],
  });
}

function buildTeamSheet(
  team: RosterExportTeam,
  formatDate: (value: string) => string,
  style: (hex: string, kind: "title" | "header") => number,
): { xml: string; tabColor: string } {
  const colors = parseClubColors(team.clubColors);
  const primary = colors.hexes[0] ?? NEUTRAL;
  const secondary = colors.hexes[1] ?? primary;
  const title = style(primary, "title");
  const header = style(secondary, "header");
  const titleText = colors.name ? `${team.teamName} · ${colors.name}` : team.teamName;
  const headerCells = PLAYER_HEADERS.map((label, index) => textCell(`${columnName(index)}2`, label, header)).join("");
  const players = [...team.players].sort((a, b) => {
    const last = a.lastName.localeCompare(b.lastName, "nl", { sensitivity: "base" });
    if (last !== 0) return last;
    return a.firstName.localeCompare(b.firstName, "nl", { sensitivity: "base" });
  });
  const body =
    players.length === 0
      ? [row(3, textCell("A3", "Geen spelers ingeschreven", BODY))]
      : players.map((player, index) => {
          const line = index + 3;
          const texts = [
            player.lastName ?? "",
            player.firstName ?? "",
            player.birthDate ? formatDate(player.birthDate) : "",
            knownDate(player.registeredOn, player.registeredKnown, formatDate),
            knownDate(player.teamSince, player.teamSinceKnown, formatDate),
          ];
          const cells = [
            ...texts.map((value, column) => textCell(`${columnName(column)}${line}`, value, BODY)),
            numberCell(`F${line}`, player.matchesPlayed, NUM),
            numberCell(`G${line}`, player.yellowCards, NUM),
            numberCell(`H${line}`, player.redCards, NUM),
            numberCell(`I${line}`, player.suspendedMatchesRemaining, NUM),
          ].join("");
          return row(line, cells);
        });

  return {
    tabColor: primary,
    xml: sheetXml({
      tabColor: primary,
      freezeRow: 2,
      filterRef: players.length > 0 ? `A2:I${players.length + 2}` : null,
      widths: [22, 18, 16, 22, 22, 24, 14, 14, 16],
      merges: ["A1:I1"],
      rows: [row(1, textCell("A1", titleText, title), 26), row(2, headerCells, 20), ...body],
    }),
  };
}

export function buildPlayerRosterExcelBytes(
  payload: RosterExportPayload,
  formatDate: (value: string) => string,
): Uint8Array {
  const { book, idFor } = createStyleBook();
  const used = new Set<string>();
  const sheets: SheetSpec[] = [
    { name: uniqueSheetName("Overzicht", used), tabColor: NEUTRAL, xml: buildOverview(payload.teams, payload.events, idFor) },
    { name: uniqueSheetName("Mutaties", used), tabColor: NEUTRAL, xml: buildMutations(payload.events, formatDate, idFor) },
  ];

  const teams = [...payload.teams].sort((a, b) => a.teamName.localeCompare(b.teamName, "nl", { sensitivity: "base" }));
  for (const team of teams) {
    const built = buildTeamSheet(team, formatDate, idFor);
    sheets.push({
      name: uniqueSheetName(team.teamName, used),
      tabColor: built.tabColor,
      xml: built.xml,
    });
  }

  const overrides = [
    `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>`,
    `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>`,
    ...sheets.map(
      (_, index) =>
        `<Override PartName="/xl/worksheets/sheet${index + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
    ),
  ];
  const workbookSheets = sheets
    .map(
      (sheet, index) =>
        `<sheet name="${xmlEscape(sheet.name)}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`,
    )
    .join("");
  const workbookRels = [
    ...sheets.map(
      (_, index) =>
        `<Relationship Id="rId${index + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${index + 1}.xml"/>`,
    ),
    `<Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`,
  ].join("");

  const files: Record<string, Uint8Array> = {
    "[Content_Types].xml": textBytes(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  ${overrides.join("\n  ")}
</Types>`),
    "_rels/.rels": textBytes(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`),
    "xl/workbook.xml": textBytes(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>${workbookSheets}</sheets>
</workbook>`),
    "xl/_rels/workbook.xml.rels": textBytes(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${workbookRels}
</Relationships>`),
    "xl/styles.xml": textBytes(stylesXml(book)),
  };

  sheets.forEach((sheet, index) => {
    files[`xl/worksheets/sheet${index + 1}.xml`] = textBytes(sheet.xml);
  });

  return zipStored(files);
}

export function buildPlayerRosterExcel(
  payload: RosterExportPayload,
  formatDate: (value: string) => string,
): Blob {
  const zipped = buildPlayerRosterExcelBytes(payload, formatDate);
  return new Blob([zipped as unknown as ArrayBuffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}
