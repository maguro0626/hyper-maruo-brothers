// BGM manifest: slot -> { file, title, composer, licence, source }.
// Files are lazy-loaded per scene (not precached; SW runtime-caches
// on first play). Jingles (clear/gameover/powerup) have no files and
// use the procedural originals in audio.js.
// Licences verified on OpenGameArt.org pages 2026-12-27.
const MINTO = {
  composer: 'MintoDog',
  licence: 'CC0',
  source: 'https://opengameart.org/ (8bit Action set)',
};
export const BGM_TRACKS = {
  title:       { file: 'audio/bgm/title.mp3',       title: '8bit Action (Title)',       ...MINTO },
  overworld:   { file: 'audio/bgm/overworld.mp3',   title: '8bit Action (Overworld)',   ...MINTO },
  underground: { file: 'audio/bgm/underground.mp3', title: '8bit Action (Underground)', ...MINTO },
  beach:       { file: 'audio/bgm/beach.mp3',       title: '8bit Action (Beach)',       ...MINTO },
  castle:      { file: 'audio/bgm/castle.mp3',      title: '8bit Action (Castle)',      ...MINTO },
  boss:        { file: 'audio/bgm/boss.mp3',        title: '8bit Action (Boss)',        ...MINTO },
  boss_climax: { file: 'audio/bgm/boss_climax.mp3', title: '8bit Action (Boss Climax)', ...MINTO },
  map:         { file: 'audio/bgm/map.mp3',         title: '8bit Action (Map)',         ...MINTO },
  athletic:    { file: 'audio/bgm/athletic.mp3',    title: '8bit Action (Athletic)',    ...MINTO },
  snow:        { file: 'audio/bgm/snow.mp3',        title: '8bit Action (Snow)',        ...MINTO },
  ending:      { file: 'audio/bgm/ending.mp3',      title: '8bit Action (Ending)',      ...MINTO },
  water: {
    file: 'audio/bgm/water.mp3',
    title: 'Sailor Waltz with Water Effects C64 Style',
    composer: 'skrjablin',
    licence: 'CC-BY 3.0 (https://creativecommons.org/licenses/by/3.0/)',
    source: 'https://opengameart.org/ (transcoded to MP3)',
  },
  night: {
    file: 'audio/bgm/night.mp3',
    title: 'Music Box: Cute Tune',
    composer: 'Aureolus_Omicron',
    licence: 'CC0',
    source: 'https://opengameart.org/',
  },
};
