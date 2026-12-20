"use strict";
/**
 * Primary-source verified 2026 Indiana County Local Income Tax (LIT) rules — all 88 remaining
 * Indiana counties (combining with IN_ALLEN #02, IN_HAMILTON #29, IN_LAKE #45, and IN_MARION #49
 * in payroll-local-tax-tables.ts to reach 92/92 = 100% of Indiana counties).
 *
 * Primary source: Indiana Department of Revenue (DOR) Departmental Notice #1
 * (R47 / 10-26, cross-verified against R48 / 01-27 at https://www.in.gov/dor/files/dn01.pdf
 * where 88 counties carry zero change from Oct. 1, 2026 and the 4 asterisked counties —
 * LaPorte #46, Miami #52, Monroe #53, Tippecanoe #79 — retain their verified 2026 R47 rates
 * with explicit Jan. 1, 2027 change notes).
 *
 *
 * @module payroll-local-tax-tables-in
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.LOCAL_TAX_RULES_IN = void 0;
const payroll_local_tax_tables_1 = require("./payroll-local-tax-tables");
const INDIANA_REMAINING_COUNTIES = [
    ['IN_ADAMS', 'Adams County, IN', '01', 0.016],
    ['IN_BARTHOLOMEW', 'Bartholomew County, IN', '03', 0.0175],
    ['IN_BENTON', 'Benton County, IN', '04', 0.0179],
    ['IN_BLACKFORD', 'Blackford County, IN', '05', 0.025],
    ['IN_BOONE', 'Boone County, IN', '06', 0.0171],
    ['IN_BROWN', 'Brown County, IN', '07', 0.025234],
    ['IN_CARROLL', 'Carroll County, IN', '08', 0.024733],
    ['IN_CASS', 'Cass County, IN', '09', 0.0295],
    ['IN_CLARK', 'Clark County, IN', '10', 0.02],
    ['IN_CLAY', 'Clay County, IN', '11', 0.0235],
    ['IN_CLINTON', 'Clinton County, IN', '12', 0.0265],
    ['IN_CRAWFORD', 'Crawford County, IN', '13', 0.0165],
    ['IN_DAVIESS', 'Daviess County, IN', '14', 0.015],
    ['IN_DEARBORN', 'Dearborn County, IN', '15', 0.014],
    ['IN_DECATUR', 'Decatur County, IN', '16', 0.0245],
    ['IN_DEKALB', 'DeKalb County, IN', '17', 0.0213],
    ['IN_DELAWARE', 'Delaware County, IN', '18', 0.015],
    ['IN_DUBOIS', 'Dubois County, IN', '19', 0.012],
    ['IN_ELKHART', 'Elkhart County, IN', '20', 0.02],
    ['IN_FAYETTE', 'Fayette County, IN', '21', 0.0282],
    ['IN_FLOYD', 'Floyd County, IN', '22', 0.0189],
    ['IN_FOUNTAIN', 'Fountain County, IN', '23', 0.021],
    ['IN_FRANKLIN', 'Franklin County, IN', '24', 0.017],
    ['IN_FULTON', 'Fulton County, IN', '25', 0.0288],
    ['IN_GIBSON', 'Gibson County, IN', '26', 0.013],
    ['IN_GRANT', 'Grant County, IN', '27', 0.0275],
    ['IN_GREENE', 'Greene County, IN', '28', 0.0235],
    ['IN_HANCOCK', 'Hancock County, IN', '30', 0.0194],
    ['IN_HARRISON', 'Harrison County, IN', '31', 0.01],
    ['IN_HENDRICKS', 'Hendricks County, IN', '32', 0.017],
    ['IN_HENRY', 'Henry County, IN', '33', 0.0202],
    ['IN_HOWARD', 'Howard County, IN', '34', 0.0235],
    ['IN_HUNTINGTON', 'Huntington County, IN', '35', 0.0195],
    ['IN_JACKSON', 'Jackson County, IN', '36', 0.021],
    ['IN_JASPER', 'Jasper County, IN', '37', 0.02864],
    ['IN_JAY', 'Jay County, IN', '38', 0.025],
    ['IN_JEFFERSON', 'Jefferson County, IN', '39', 0.0103],
    ['IN_JENNINGS', 'Jennings County, IN', '40', 0.025],
    ['IN_JOHNSON', 'Johnson County, IN', '41', 0.014],
    ['IN_KNOX', 'Knox County, IN', '42', 0.017],
    ['IN_KOSCIUSKO', 'Kosciusko County, IN', '43', 0.01],
    ['IN_LAGRANGE', 'LaGrange County, IN', '44', 0.0165],
    ['IN_LAPORTE', 'LaPorte County, IN', '46', 0.0145, 'Changes to 1.65% eff. Jan. 1, 2027 (DN #1 R48).'],
    ['IN_LAWRENCE', 'Lawrence County, IN', '47', 0.0175],
    ['IN_MADISON', 'Madison County, IN', '48', 0.0225],
    ['IN_MARSHALL', 'Marshall County, IN', '50', 0.0125],
    ['IN_MARTIN', 'Martin County, IN', '51', 0.025],
    ['IN_MIAMI', 'Miami County, IN', '52', 0.0254, 'Changes to 2.40% eff. Jan. 1, 2027 (DN #1 R48).'],
    ['IN_MONROE', 'Monroe County (Bloomington), IN', '53', 0.0214, 'Changes to 2.205% eff. Jan. 1, 2027 (DN #1 R48).'],
    ['IN_MONTGOMERY', 'Montgomery County, IN', '54', 0.0265],
    ['IN_MORGAN', 'Morgan County, IN', '55', 0.0272],
    ['IN_NEWTON', 'Newton County, IN', '56', 0.01],
    ['IN_NOBLE', 'Noble County, IN', '57', 0.0175],
    ['IN_OHIO', 'Ohio County, IN', '58', 0.02],
    ['IN_ORANGE', 'Orange County, IN', '59', 0.0175],
    ['IN_OWEN', 'Owen County, IN', '60', 0.025],
    ['IN_PARKE', 'Parke County, IN', '61', 0.0265],
    ['IN_PERRY', 'Perry County, IN', '62', 0.014],
    ['IN_PIKE', 'Pike County, IN', '63', 0.012],
    ['IN_PORTER', 'Porter County (Valparaiso), IN', '64', 0.005],
    ['IN_POSEY', 'Posey County, IN', '65', 0.0145],
    ['IN_PULASKI', 'Pulaski County, IN', '66', 0.0285],
    ['IN_PUTNAM', 'Putnam County, IN', '67', 0.023],
    ['IN_RANDOLPH', 'Randolph County, IN', '68', 0.03],
    ['IN_RIPLEY', 'Ripley County, IN', '69', 0.0238],
    ['IN_RUSH', 'Rush County, IN', '70', 0.0215],
    ['IN_ST_JOSEPH', 'St. Joseph County (South Bend), IN', '71', 0.0175],
    ['IN_SCOTT', 'Scott County, IN', '72', 0.0216],
    ['IN_SHELBY', 'Shelby County, IN', '73', 0.017],
    ['IN_SPENCER', 'Spencer County, IN', '74', 0.008],
    ['IN_STARKE', 'Starke County, IN', '75', 0.0171],
    ['IN_STEUBEN', 'Steuben County, IN', '76', 0.0199],
    ['IN_SULLIVAN', 'Sullivan County, IN', '77', 0.017],
    ['IN_SWITZERLAND', 'Switzerland County, IN', '78', 0.0145],
    ['IN_TIPPECANOE', 'Tippecanoe County (Lafayette), IN', '79', 0.0128, 'Changes to 1.38% eff. Jan. 1, 2027 (DN #1 R48).'],
    ['IN_TIPTON', 'Tipton County, IN', '80', 0.026],
    ['IN_UNION', 'Union County, IN', '81', 0.0275],
    ['IN_VANDERBURGH', 'Vanderburgh County (Evansville), IN', '82', 0.0125],
    ['IN_VERMILLION', 'Vermillion County, IN', '83', 0.015],
    ['IN_VIGO', 'Vigo County (Terre Haute), IN', '84', 0.02],
    ['IN_WABASH', 'Wabash County, IN', '85', 0.029],
    ['IN_WARREN', 'Warren County, IN', '86', 0.0212],
    ['IN_WARRICK', 'Warrick County, IN', '87', 0.01],
    ['IN_WASHINGTON', 'Washington County, IN', '88', 0.02],
    ['IN_WAYNE', 'Wayne County, IN', '89', 0.0125],
    ['IN_WELLS', 'Wells County, IN', '90', 0.021],
    ['IN_WHITE', 'White County, IN', '91', 0.0232],
    ['IN_WHITLEY', 'Whitley County, IN', '92', 0.016829],
];
function formatPct(rate) {
    const pct = Math.round(rate * 1_000_000) / 10_000;
    return `${pct}%`;
}
function buildIndianaCountyRules(rows) {
    const out = {};
    for (const [code, name, countyNum, rate, nextYearNote] of rows) {
        const baseNote = `${formatPct(rate)} County ${countyNum} LIT after $1,000/WH-4 exemption.`;
        out[code] = {
            ...payroll_local_tax_tables_1.IN_COUNTY_BASE,
            code,
            name,
            rate,
            source: `IN DOR Departmental Notice #1 (R47/10-26, County ${countyNum} 2026 LIT Rate).`,
            note: nextYearNote ? `${baseNote} ${nextYearNote}` : baseNote,
        };
    }
    return out;
}
exports.LOCAL_TAX_RULES_IN = buildIndianaCountyRules(INDIANA_REMAINING_COUNTIES);
