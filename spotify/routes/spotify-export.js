"use strict";
/**
 * -----------------------------------------------------------------------------
 * @module spotify-export
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.rejectClientOverrideHeaders = rejectClientOverrideHeaders;
exports.csvCell = csvCell;
exports.safeSpotifyUrl = safeSpotifyUrl;
exports.parseSpotifyExportFilter = parseSpotifyExportFilter;
exports.filterPlaylists = filterPlaylists;
exports.playlistsToCsv = playlistsToCsv;
exports.buildTasteLibraryExport = buildTasteLibraryExport;
exports.parseTopTracksFilter = parseTopTracksFilter;
exports.filterTopTracks = filterTopTracks;
exports.topTracksToCsv = topTracksToCsv;
exports.tasteNotesToCsv = tasteNotesToCsv;
exports.buildLibrarySummary = buildLibrarySummary;
const FORMULA_LEAD = /^[=+\-@\t\r]/;
const OVERRIDE_HEADERS = [
    'x-user-id',
    'x-user-sub',
    'x-tenant-id',
    'x-forwarded-user',
    'x-remote-user',
    'x-auth-user',
];
/** Reject untrusted client identity override headers on read-only export routes. */
function rejectClientOverrideHeaders(req, trustedServiceSub) {
    if (trustedServiceSub)
        return null;
    const headers = (req && req.headers) || {};
    for (const name of OVERRIDE_HEADERS) {
        const raw = headers[name];
        if (raw !== undefined && String(raw).trim() !== '') {
            return {
                ok: false,
                error: 'identity_override_rejected',
                message: 'Caller identity override headers are not permitted.',
            };
        }
    }
    return null;
}
/** Escape a CSV text cell per RFC 4180 and neutralize spreadsheet formula triggers. */
function csvCell(value) {
    let text = value === null || value === undefined ? '' : String(value);
    if (FORMULA_LEAD.test(text))
        text = `'${text}`;
    if (/[",\r\n]/.test(text))
        return `"${text.replace(/"/g, '""')}"`;
    return text;
}
/** Allow only https://open.spotify.com/ links in exported files. */
function safeSpotifyUrl(value) {
    const raw = String(value || '').trim();
    if (!raw)
        return '';
    try {
        const parsed = new URL(raw);
        return parsed.protocol === 'https:' && parsed.hostname === 'open.spotify.com' ? parsed.toString() : '';
    }
    catch {
        return '';
    }
}
/** Validate query parameters for read-only Spotify export endpoints. */
function parseSpotifyExportFilter(query, allowQueryParam) {
    const src = query && typeof query === 'object' ? query : {};
    const allowed = new Set(allowQueryParam ? ['q'] : []);
    for (const key of Object.keys(src)) {
        if (!allowed.has(key)) {
            return {
                ok: false,
                error: 'invalid_spotify_filter',
                message: `Unsupported filter parameter: ${key}`,
            };
        }
    }
    const rawQ = allowQueryParam ? src.q : undefined;
    if (Array.isArray(rawQ)) {
        return { ok: false, error: 'invalid_spotify_filter', message: 'Filter q must be a single string.' };
    }
    const q = rawQ === undefined || rawQ === null ? '' : String(rawQ).trim();
    if (q.length > 120) {
        return { ok: false, error: 'invalid_spotify_filter', message: 'Filter q must be 120 characters or fewer.' };
    }
    return { ok: true, q };
}
/** Filter playlists case-insensitively by name, owner, or description. */
function filterPlaylists(playlists, q) {
    const needle = String(q || '').trim().toLowerCase();
    if (!needle)
        return [...playlists];
    return playlists.filter((pl) => {
        const hay = [pl.name, pl.owner, pl.description].map((v) => String(v || '').toLowerCase()).join(' ');
        return hay.includes(needle);
    });
}
/** Format playlists as RFC 4180 CSV with formula-safe text cells and numeric track counts. */
function playlistsToCsv(playlists) {
    const lines = ['Playlist,Owner,Tracks,Spotify URL'];
    for (const pl of playlists) {
        const count = Number(pl.trackCount);
        const tracks = Number.isFinite(count) && count >= 0 ? String(Math.floor(count)) : '';
        lines.push([
            csvCell(pl.name || ''),
            csvCell(pl.owner || ''),
            tracks,
            csvCell(safeSpotifyUrl(pl.url)),
        ].join(','));
    }
    return `${lines.join('\r\n')}\r\n`;
}
/** Normalize an array of strings to trimmed, non-empty, unique values. */
function cleanStrings(values, limit) {
    if (!Array.isArray(values))
        return [];
    const seen = new Set();
    const out = [];
    for (const item of values) {
        const text = String(item || '').trim().slice(0, 160);
        const key = text.toLowerCase();
        if (!text || seen.has(key))
            continue;
        seen.add(key);
        out.push(text);
        if (out.length >= limit)
            break;
    }
    return out;
}
/** Build a strictly allowlisted, credential-free Spotify taste & library JSON export. */
function buildTasteLibraryExport(input) {
    const p = input.profile || {};
    const genres = cleanStrings(p.favorite_genres ?? p.favoriteGenres, 50);
    const artists = cleanStrings(p.favorite_artists ?? p.favoriteArtists, 50);
    const notes = cleanStrings(input.rememberedNotes || [], 100);
    const playlists = (input.playlists || []).map((pl) => ({
        id: String(pl.id || ''),
        name: String(pl.name || ''),
        owner: String(pl.owner || ''),
        trackCount: Number.isFinite(Number(pl.trackCount)) ? Math.max(0, Math.floor(Number(pl.trackCount))) : 0,
        url: safeSpotifyUrl(pl.url) || null,
    }));
    const topTracks = (input.topTracks || []).map((t) => ({
        id: String(t.id || ''),
        title: String(t.title || ''),
        artist: String(t.artist || ''),
        album: String(t.album || ''),
        explicit: Boolean(t.explicit),
        url: safeSpotifyUrl(t.url) || null,
    }));
    const totalTracks = playlists.reduce((sum, pl) => sum + pl.trackCount, 0);
    return {
        exportedAt: input.exportedAt || new Date().toISOString(),
        connected: Boolean(input.connected),
        account: input.me
            ? {
                displayName: input.me.displayName ? String(input.me.displayName) : null,
                product: input.me.product ? String(input.me.product) : null,
                country: input.me.country ? String(input.me.country) : null,
            }
            : null,
        profile: {
            displayName: p.display_name ? String(p.display_name) : null,
            favoriteGenres: genres,
            favoriteArtists: artists,
            notes: p.notes ? String(p.notes) : null,
            onboarded: Boolean(p.onboarded),
        },
        rememberedNotes: notes,
        summary: {
            playlistCount: playlists.length,
            totalTracks,
            topTrackCount: topTracks.length,
            noteCount: notes.length,
            genreCount: genres.length,
            artistCount: artists.length,
        },
        playlists,
        topTracks,
    };
}
const TOP_TRACK_FILTER_KEYS = new Set(['q', 'explicit']);
const EXPLICIT_MODES = new Set(['all', 'clean', 'explicit']);
/** Validate query parameters for filtered Spotify top-tracks CSV export. */
function parseTopTracksFilter(query) {
    const src = query && typeof query === 'object' ? query : {};
    for (const key of Object.keys(src)) {
        if (!TOP_TRACK_FILTER_KEYS.has(key)) {
            return {
                ok: false,
                error: 'invalid_spotify_filter',
                message: `Unsupported filter parameter: ${key}`,
            };
        }
    }
    if (Array.isArray(src.q) || Array.isArray(src.explicit)) {
        return {
            ok: false,
            error: 'invalid_spotify_filter',
            message: 'Filter parameters must be single strings.',
        };
    }
    const q = src.q === undefined || src.q === null ? '' : String(src.q).trim();
    if (q.length > 120) {
        return {
            ok: false,
            error: 'invalid_spotify_filter',
            message: 'Filter q must be 120 characters or fewer.',
        };
    }
    const rawExplicit = src.explicit === undefined || src.explicit === null || String(src.explicit).trim() === ''
        ? 'all'
        : String(src.explicit).trim().toLowerCase();
    if (!EXPLICIT_MODES.has(rawExplicit)) {
        return {
            ok: false,
            error: 'invalid_spotify_filter',
            message: 'Filter explicit must be one of: all, clean, explicit.',
        };
    }
    return { ok: true, q, explicit: rawExplicit };
}
/** Filter top tracks by explicit mode and case-insensitive keyword across title, artist, and album. */
function filterTopTracks(tracks, filter) {
    const needle = String(filter.q || '').trim().toLowerCase();
    const mode = filter.explicit || 'all';
    return (tracks || []).filter((track) => {
        const isExplicit = Boolean(track.explicit);
        if (mode === 'clean' && isExplicit)
            return false;
        if (mode === 'explicit' && !isExplicit)
            return false;
        if (!needle)
            return true;
        const hay = [track.title, track.artist, track.album].map((v) => String(v || '').toLowerCase()).join(' ');
        return hay.includes(needle);
    });
}
/** Format top tracks as formula-safe RFC 4180 CSV with 1-based rank and allowlisted Spotify URLs. */
function topTracksToCsv(tracks) {
    const lines = ['Rank,Track,Artist,Album,Explicit,Spotify URL'];
    tracks.forEach((track, idx) => {
        lines.push([
            String(idx + 1),
            csvCell(track.title || ''),
            csvCell(track.artist || ''),
            csvCell(track.album || ''),
            track.explicit ? 'yes' : 'no',
            csvCell(safeSpotifyUrl(track.url)),
        ].join(','));
    });
    return `${lines.join('\r\n')}\r\n`;
}
/** Format saved music taste profile entries and remembered concierge notes as formula-safe RFC 4180 CSV. */
function tasteNotesToCsv(input) {
    const p = input.profile || {};
    const genres = cleanStrings(p.favorite_genres ?? p.favoriteGenres, 50);
    const artists = cleanStrings(p.favorite_artists ?? p.favoriteArtists, 50);
    const profileNote = String(p.notes || '').trim().slice(0, 400);
    const notes = cleanStrings(input.rememberedNotes || [], 100);
    const needle = String(input.q || '').trim().toLowerCase();
    const rows = [
        ...genres.map((value) => ({ kind: 'genre', value })),
        ...artists.map((value) => ({ kind: 'artist', value })),
        ...(profileNote ? [{ kind: 'profile_note', value: profileNote }] : []),
        ...notes.map((value) => ({ kind: 'concierge_note', value })),
    ].filter((row) => !needle || `${row.kind} ${row.value}`.toLowerCase().includes(needle));
    const lines = ['Kind,Value'];
    for (const row of rows) {
        lines.push([csvCell(row.kind), csvCell(row.value)].join(','));
    }
    return `${lines.join('\r\n')}\r\n`;
}
/** Build an owner-scoped, credential-free Spotify library and taste summary payload. */
function buildLibrarySummary(input) {
    const p = input.profile || {};
    const genres = cleanStrings(p.favorite_genres ?? p.favoriteGenres, 50);
    const artists = cleanStrings(p.favorite_artists ?? p.favoriteArtists, 50);
    const notes = cleanStrings(input.rememberedNotes || [], 100);
    const playlists = input.playlists || [];
    const topTracks = input.topTracks || [];
    const totalPlaylistTracks = playlists.reduce((sum, pl) => {
        const n = Number(pl.trackCount);
        return sum + (Number.isFinite(n) && n > 0 ? Math.floor(n) : 0);
    }, 0);
    const explicitTopTrackCount = topTracks.filter((t) => Boolean(t.explicit)).length;
    return {
        schema: 'spotify-library-summary.v1',
        generatedAt: input.generatedAt || new Date().toISOString(),
        connected: Boolean(input.connected),
        account: input.me
            ? {
                displayName: input.me.displayName ? String(input.me.displayName) : null,
                product: input.me.product ? String(input.me.product) : null,
                country: input.me.country ? String(input.me.country) : null,
            }
            : null,
        summary: {
            playlistCount: playlists.length,
            totalPlaylistTracks,
            topTrackCount: topTracks.length,
            explicitTopTrackCount,
            cleanTopTrackCount: topTracks.length - explicitTopTrackCount,
            genreCount: genres.length,
            artistCount: artists.length,
            noteCount: notes.length,
        },
        taste: {
            favoriteGenres: genres,
            favoriteArtists: artists,
            hasProfileNote: Boolean(String(p.notes || '').trim()),
            onboarded: Boolean(p.onboarded),
        },
    };
}
