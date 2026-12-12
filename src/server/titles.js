// "New Slang - 2021 Remaster" → "New Slang". Spotify writes the edition in the title; other services do not.
const EDITION = /\s*[-–([]\s*(\d{4}\s+)?(digital(ly)?\s+)?remaster(ed|izado|izada)?(\s+\d{4})?(\s+version)?\s*[)\]]?\s*$/i;
const withoutEdition = (track) => String(track).replace(EDITION, '').trim() || String(track);

module.exports = { withoutEdition };
