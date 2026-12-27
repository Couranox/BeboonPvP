// ==========================================
// MODDABLE SFX MANIFEST (works over file:// & HTTP)
// ==========================================
// Drop .mp3 / .ogg / .wav files into the sfx/ folder and map any sound ID below
// to replace its built-in procedural Web Audio synthesizer.
// Unlisted sound IDs automatically fall back to the built-in synth.
//
// Supported formats per sound ID:
//   1. Single file:
//      "bow_shoot": "my_bow.mp3"
//
//   2. Random variant list:
//      "melee_clash": ["sword1.ogg", "sword2.ogg"]
//
//   3. Full config object:
//      "siege_impact": {
//          files: ["boom1.wav", "boom2.wav"],
//          volume: 1.1,
//          pitchMin: 0.9,
//          pitchMax: 1.05,
//          cooldownMs: 120,
//          maxVoices: 3,
//          maxDist: 120
//      }
//
// See sfx/README.md for the full list of all 24 sound IDs and runtime API.

window.SFX_MANIFEST = {
    basePath: "sfx/",
    sounds: {
        // Examples (uncomment after adding files to sfx/):
        // "bow_shoot": "bow_shoot.mp3",
        // "melee_clash": ["sword_hit_1.ogg", "sword_hit_2.ogg"],
        // "siege_impact": { files: ["catapult_boom.wav"], volume: 1.1, pitchMin: 0.9, pitchMax: 1.05, cooldownMs: 120, maxVoices: 3, maxDist: 120 }
    }
};
