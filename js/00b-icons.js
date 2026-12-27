// --- SHARED VECTOR SVG ICON REGISTRY ---
// Purely visual; zero dependency on system emoji fonts, network, or GameRNG.
const GAME_ICONS = {
    // Resources & Luxuries
    gold: `<circle cx="12" cy="12" r="9" fill="#ffd54f" stroke="#8d5500" stroke-width="1.5"/><circle cx="12" cy="12" r="6.2" fill="#ffca28" stroke="#c67c00" stroke-width="1"/><path d="M12,8 L14.2,12 L12,16 L9.8,12 Z" fill="#fff3c4" stroke="#b26a00" stroke-width="0.8"/><path d="M7.5,7.2 A6.8,6.8 0 0 1 13.5,5.4" fill="none" stroke="#ffffff" stroke-width="1.2" stroke-linecap="round"/>`,
    food: `<path d="M5,20 C9,16 14,11 19,5" fill="none" stroke="#9e6700" stroke-width="1.8" stroke-linecap="round"/><ellipse cx="10" cy="14.5" rx="1.7" ry="3" transform="rotate(-15 10 14.5)" fill="#ffd54f" stroke="#8d5500" stroke-width="0.9"/><ellipse cx="13.5" cy="14" rx="1.7" ry="3" transform="rotate(65 13.5 14)" fill="#ffd54f" stroke="#8d5500" stroke-width="0.9"/><ellipse cx="13" cy="11" rx="1.7" ry="3" transform="rotate(-15 13 11)" fill="#ffd54f" stroke="#8d5500" stroke-width="0.9"/><ellipse cx="16.5" cy="10.5" rx="1.7" ry="3" transform="rotate(65 16.5 10.5)" fill="#ffd54f" stroke="#8d5500" stroke-width="0.9"/><ellipse cx="16.2" cy="7.5" rx="1.6" ry="2.8" transform="rotate(25 16.2 7.5)" fill="#ffe082" stroke="#8d5500" stroke-width="0.9"/>`,
    bread: `<g transform="rotate(-32 12 12)"><rect x="3" y="8.2" width="18" height="7.6" rx="3.8" fill="#e0943a" stroke="#5d320c" stroke-width="1.4"/><path d="M7.5,9.2 L9.5,14.8 M11.5,9.2 L13.5,14.8 M15.5,9.2 L17.5,14.8" stroke="#ffe0b2" stroke-width="1.5" stroke-linecap="round"/></g>`,
    wood: `<path d="M4,10 C3,10 2.5,11.8 2.5,13.5 C2.5,15.5 3.2,17 4.5,17 L17.5,17 L17.5,10 Z" fill="#795548" stroke="#3e2723" stroke-width="1.4" stroke-linejoin="round"/><path d="M8,10 L10.5,6.8 L12.8,7.6 L11,10" fill="#795548" stroke="#3e2723" stroke-width="1.2" stroke-linejoin="round"/><ellipse cx="17.5" cy="13.5" rx="3.2" ry="3.5" fill="#f3d5a5" stroke="#3e2723" stroke-width="1.4"/><ellipse cx="17.5" cy="13.5" rx="1.5" ry="1.7" fill="none" stroke="#b5834a" stroke-width="0.9"/><line x1="6" y1="12.5" x2="12.5" y2="12.5" stroke="#4e342e" stroke-width="1" stroke-linecap="round"/>`,
    stone: `<polygon points="3.5,17.5 5,9.5 10.5,5 17.5,6.5 20.5,12.5 18.5,18.5 8,19" fill="#90a4ae" stroke="#263238" stroke-width="1.4" stroke-linejoin="round"/><polygon points="5,9.5 10.5,5 17.5,6.5 13,11.5 7.5,12" fill="#cfd8dc"/><polygon points="13,11.5 17.5,6.5 20.5,12.5 18.5,18.5 11.5,18.7" fill="#78909c"/><polyline points="7.5,12 13,11.5 11.5,18.5" fill="none" stroke="#37474f" stroke-width="1" stroke-linejoin="round"/>`,
    iron: `<g transform="rotate(-40 12 12)"><rect x="3" y="8.5" width="10" height="7" rx="3.5" fill="none" stroke="#263238" stroke-width="3.6"/><rect x="3" y="8.5" width="10" height="7" rx="3.5" fill="none" stroke="#cfd8dc" stroke-width="1.8"/><rect x="11" y="8.5" width="10" height="7" rx="3.5" fill="none" stroke="#263238" stroke-width="3.6"/><rect x="11" y="8.5" width="10" height="7" rx="3.5" fill="none" stroke="#b0bec5" stroke-width="1.8"/></g>`,
    brew: `<path d="M16,10 H18.5 A2,2 0 0 1 20.5,12 V15.5 A2,2 0 0 1 18.5,17.5 H16" fill="none" stroke="#3e2723" stroke-width="2.6"/><path d="M16,10 H18.5 A2,2 0 0 1 20.5,12 V15.5 A2,2 0 0 1 18.5,17.5 H16" fill="none" stroke="#ffd54f" stroke-width="1.2"/><rect x="6" y="8.5" width="10" height="12" rx="1.5" fill="#ffb300" stroke="#4e342e" stroke-width="1.4"/><line x1="9" y1="11.5" x2="9" y2="18" stroke="#ffe082" stroke-width="1.2" stroke-linecap="round"/><line x1="12.5" y1="11.5" x2="12.5" y2="18" stroke="#e68a00" stroke-width="1.2" stroke-linecap="round"/><path d="M5.5,8.8 C5,7 6.5,5.5 8.2,6 C9,4.3 11.8,4.3 12.6,5.8 C14.5,5.3 16.5,6.8 16,8.8 Z" fill="#ffffff" stroke="#78909c" stroke-width="1.1"/>`,
    brewery: `<g transform="rotate(-8 8 14)"><rect x="3.5" y="9.5" width="7.5" height="10" rx="1.2" fill="#ffb300" stroke="#4e342e" stroke-width="1.3"/><path d="M3.2,9.8 C3,8 4.8,7 6.2,7.5 C7.2,6.2 9.8,6.8 11,9.8 Z" fill="#ffffff" stroke="#78909c" stroke-width="1"/></g><g transform="rotate(8 16 14)"><rect x="13" y="9.5" width="7.5" height="10" rx="1.2" fill="#ffa000" stroke="#4e342e" stroke-width="1.3"/><path d="M12.8,9.8 C13,7.8 15,6.5 16.8,7.4 C18.2,6.5 20.8,7.5 20.6,9.8 Z" fill="#ffffff" stroke="#78909c" stroke-width="1"/></g><path d="M12,3 V5.5 M9.5,4.2 L10.6,5.8 M14.5,4.2 L13.4,5.8" stroke="#ffd54f" stroke-width="1.4" stroke-linecap="round"/>`,
    furniture: `<path d="M6.5,3.5 V20.5 M14,3.5 V13.5 M6.5,6 H14 M6.5,9.5 H14" stroke="#4e342e" stroke-width="2.6" stroke-linecap="round"/><path d="M6.5,3.5 V20.5 M14,3.5 V13.5 M6.5,6 H14 M6.5,9.5 H14" stroke="#d7995b" stroke-width="1.3" stroke-linecap="round"/><polygon points="5.5,13 15,13 18.5,15 8.5,15" fill="#e6ad70" stroke="#4e342e" stroke-width="1.3" stroke-linejoin="round"/><path d="M9,15 V21 M17.5,15 V20.5" stroke="#4e342e" stroke-width="2.6" stroke-linecap="round"/><path d="M9,15 V21 M17.5,15 V20.5" stroke="#c58345" stroke-width="1.3" stroke-linecap="round"/>`,
    gem: `<polygon points="7,4.5 17,4.5 21,9.5 12,20.5 3,9.5" fill="#29b6f6" stroke="#01579b" stroke-width="1.4" stroke-linejoin="round"/><polygon points="7,4.5 17,4.5 15,9.5 9,9.5" fill="#b3e5fc"/><polygon points="3,9.5 9,9.5 12,20.5" fill="#039be5"/><polygon points="15,9.5 21,9.5 12,20.5" fill="#0277bd"/><polyline points="3,9.5 21,9.5 M7,4.5 9,9.5 12,20.5 15,9.5 17,4.5" fill="none" stroke="#01579b" stroke-width="0.9" stroke-linejoin="round"/>`,
    fine_wares: `<path d="M7,3.5 V9 M9,3.5 V9 M11,3.5 V9 M7,8.5 C7,11 11,11 11,8.5 M9,10.5 V20.5" fill="none" stroke="#263238" stroke-width="2.4" stroke-linecap="round"/><path d="M7,3.5 V9 M9,3.5 V9 M11,3.5 V9 M7,8.5 C7,11 11,11 11,8.5 M9,10.5 V20.5" fill="none" stroke="#eceff1" stroke-width="1.2" stroke-linecap="round"/><path d="M16.5,3.5 C14,6 14,11 16.5,13 V20.5" fill="#cfd8dc" stroke="#263238" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/><line x1="16.5" y1="13" x2="16.5" y2="20.5" stroke="#eceff1" stroke-width="1.4" stroke-linecap="round"/>`,

    // Buildings & Workshops
    keep: `<path d="M3,20.5 V8.5 H5 V10.5 H7 V8.5 H9 V11.5 H15 V8.5 H17 V10.5 H19 V8.5 H21 V20.5 Z" fill="#b0bec5" stroke="#263238" stroke-width="1.4" stroke-linejoin="round"/><path d="M9,11.5 V5.5 H11 V7.2 H13 V5.5 H15 V11.5 Z" fill="#cfd8dc" stroke="#263238" stroke-width="1.3" stroke-linejoin="round"/><path d="M9.5,20.5 V15.5 A2.5,2.5 0 0 1 14.5,15.5 V20.5 Z" fill="#4e342e" stroke="#263238" stroke-width="1.1"/><line x1="12" y1="5.5" x2="12" y2="2" stroke="#263238" stroke-width="1.2"/><polygon points="12,2 16.5,3.3 12,4.6" fill="#e53935"/>`,
    house: `<rect x="15.5" y="4.5" width="2.8" height="5" fill="#8d6e63" stroke="#3e2723" stroke-width="1.1"/><rect x="5" y="11" width="14" height="9.5" fill="#f5e6cc" stroke="#3e2723" stroke-width="1.4"/><polygon points="2.5,11.8 12,3.5 21.5,11.8" fill="#c62828" stroke="#3e2723" stroke-width="1.4" stroke-linejoin="round"/><rect x="10" y="14.5" width="4" height="6" rx="0.6" fill="#6d4c41" stroke="#3e2723" stroke-width="1.1"/>`,
    pickaxe: `<line x1="5" y1="19.5" x2="15.5" y2="9" stroke="#3e2723" stroke-width="3.4" stroke-linecap="round"/><line x1="5" y1="19.5" x2="15.5" y2="9" stroke="#b57c43" stroke-width="1.8" stroke-linecap="round"/><path d="M7,4.5 C12.5,3.5 19.5,10.5 18.5,16 C17,12.5 15.2,10.8 13.5,9.5 C12.2,7.8 10.5,6 7,4.5 Z" fill="#cfd8dc" stroke="#263238" stroke-width="1.3" stroke-linejoin="round"/>`,
    crate: `<rect x="4" y="4.5" width="16" height="15" rx="1.6" fill="#d7995b" stroke="#4e342e" stroke-width="1.5"/><line x1="4" y1="8.5" x2="20" y2="8.5" stroke="#4e342e" stroke-width="1.3"/><line x1="5" y1="19" x2="19" y2="9" stroke="#9c622b" stroke-width="2"/><line x1="5" y1="9" x2="19" y2="19" stroke="#b8793d" stroke-width="1.4"/><rect x="4" y="4.5" width="16" height="15" rx="1.6" fill="none" stroke="#4e342e" stroke-width="1.5"/>`,
    stables: `<path d="M6,20 L7.5,11 C7.5,7.5 10,4.5 13,4 L14,2.5 L15.2,4.5 L19.5,8.5 C20.5,9.5 20,11.5 18.2,12 L15,11.5 L14,15 L15.5,20 Z" fill="#9c5d2b" stroke="#3e2723" stroke-width="1.4" stroke-linejoin="round"/><path d="M7.5,11 C6,10 6.2,6.5 9.5,4.8 C8.2,8 8,12 7,16" fill="none" stroke="#3e2723" stroke-width="2.2" stroke-linecap="round"/><circle cx="14.5" cy="7.5" r="1.1" fill="#263238"/>`,
    market: `<path d="M8,20.5 H16 M12,4 V20.5 M4.5,7.5 H19.5" stroke="#5d3a00" stroke-width="2.6" stroke-linecap="round"/><path d="M8,20.5 H16 M12,4 V20.5 M4.5,7.5 H19.5" stroke="#ffd54f" stroke-width="1.3" stroke-linecap="round"/><path d="M5,7.5 L2.8,14 H7.2 Z M19,7.5 L16.8,14 H21.2 Z" fill="none" stroke="#cfb060" stroke-width="1"/><path d="M2.3,14 A3,2.5 0 0 0 7.7,14 Z M16.3,14 A3,2.5 0 0 0 21.7,14 Z" fill="#ffd54f" stroke="#5d3a00" stroke-width="1.2"/>`,
    shield: `<path d="M12,2.5 L19.5,5.2 V11 C19.5,16.2 16.2,19.8 12,21.5 C7.8,19.8 4.5,16.2 4.5,11 V5.2 Z" fill="#cfd8dc" stroke="#263238" stroke-width="1.5" stroke-linejoin="round"/><path d="M12,3.4 V20.5 C15.6,18.9 18.5,15.6 18.5,11 V5.8 Z" fill="#90a4ae"/><path d="M12,5.2 L16.8,7 V11 C16.8,14.5 14.7,17.2 12,18.6" fill="none" stroke="#eceff1" stroke-width="0.9"/>`,
    coin_sack: `<path d="M9,4.5 L15,4.5 L13.5,7.5 C17.5,9 19,12.5 18.5,16.8 C18.2,19.2 15.8,20.5 12,20.5 C8.2,20.5 5.8,19.2 5.5,16.8 C5,12.5 6.5,9 10.5,7.5 Z" fill="#e6b44c" stroke="#4e342e" stroke-width="1.4" stroke-linejoin="round"/><line x1="9.5" y1="7.6" x2="14.5" y2="7.6" stroke="#b71c1c" stroke-width="1.8" stroke-linecap="round"/><circle cx="12" cy="14.3" r="3" fill="#ffd54f" stroke="#8d5500" stroke-width="1"/>`,
    wrench: `<path d="M14.2,4.2 A4.5,4.5 0 0 0 10.5,10.5 L4.5,16.5 A2,2 0 0 0 7.3,19.3 L13.3,13.3 A4.5,4.5 0 0 0 19.6,9.6 L16.8,12.4 L14.4,12 L14,9.6 L16.8,6.8 Z" fill="#cfd8dc" stroke="#263238" stroke-width="1.4" stroke-linejoin="round"/>`,
    poleturner: `<path d="M10,21 L12.5,3" stroke="#1b5e20" stroke-width="3.4" stroke-linecap="round"/><path d="M10,21 L12.5,3" stroke="#66bb6a" stroke-width="1.8" stroke-linecap="round"/><path d="M9.8,15.5 H12 M10.6,9.5 H12.8" stroke="#1b5e20" stroke-width="1.2" stroke-linecap="round"/><path d="M12.2,8 C15.5,6 18.5,6.8 19.5,8.5 C16.8,9.8 14,9.5 12.2,8 Z" fill="#81c784" stroke="#1b5e20" stroke-width="1"/><path d="M11,13.5 C8,11.5 5.2,12 4.5,13.8 C7,15 9.5,14.8 11,13.5 Z" fill="#81c784" stroke="#1b5e20" stroke-width="1"/>`,
    axe: `<line x1="5" y1="20" x2="16.5" y2="5.5" stroke="#3e2723" stroke-width="3.2" stroke-linecap="round"/><line x1="5" y1="20" x2="16.5" y2="5.5" stroke="#a1693b" stroke-width="1.7" stroke-linecap="round"/><path d="M13.5,6.5 L18.5,4.5 C21,7.5 20.5,12 17,14.5 L12.5,10 Z" fill="#cfd8dc" stroke="#263238" stroke-width="1.3" stroke-linejoin="round"/><path d="M18.2,5 C20.3,7.8 19.9,11.5 17,14" fill="none" stroke="#ffffff" stroke-width="1.1" stroke-linecap="round"/>`,
    blacksmith: `<line x1="5" y1="19.5" x2="16.5" y2="7" stroke="#3e2723" stroke-width="3" stroke-linecap="round"/><line x1="5" y1="19.5" x2="16.5" y2="7" stroke="#a1693b" stroke-width="1.5" stroke-linecap="round"/><rect x="13.5" y="3.8" width="6.5" height="3.8" rx="0.8" transform="rotate(42 16.7 5.7)" fill="#cfd8dc" stroke="#263238" stroke-width="1.2"/><line x1="19" y1="19.5" x2="7.5" y2="7" stroke="#3e2723" stroke-width="3" stroke-linecap="round"/><line x1="19" y1="19.5" x2="7.5" y2="7" stroke="#a1693b" stroke-width="1.5" stroke-linecap="round"/><rect x="4" y="3.8" width="6.5" height="3.8" rx="0.8" transform="rotate(-42 7.2 5.7)" fill="#eceff1" stroke="#263238" stroke-width="1.2"/>`,
    knightarms: `<path d="M12,2.5 C10,6 10,9.5 11,13.5 C9.8,10.2 6.5,8.5 4.2,10.5 C3,11.8 4,14.5 6.8,14.2 C5.8,13.3 6.5,11.8 8,12.5 C9.5,13.2 10.2,14.5 10.5,16 H13.5 C13.8,14.5 14.5,13.2 16,12.5 C17.5,11.8 18.2,13.3 17.2,14.2 C20,14.5 21,11.8 19.8,10.5 C17.5,8.5 14.2,10.2 13,13.5 C14,9.5 14,6 12,2.5 Z" fill="#ffd54f" stroke="#6d4300" stroke-width="1.2" stroke-linejoin="round"/><rect x="8" y="15.5" width="8" height="2" rx="0.8" fill="#ffca28" stroke="#6d4300" stroke-width="1.1"/><path d="M10.2,17.5 L9,21 L12,19.5 L15,21 L13.8,17.5 Z" fill="#ffd54f" stroke="#6d4300" stroke-width="1.1" stroke-linejoin="round"/>`,
    bow: `<path d="M7,4 C15,5.5 18.5,9 20,17" fill="none" stroke="#3e2723" stroke-width="3.2" stroke-linecap="round"/><path d="M7,4 C15,5.5 18.5,9 20,17" fill="none" stroke="#b57c43" stroke-width="1.7" stroke-linecap="round"/><line x1="7" y1="4" x2="20" y2="17" stroke="#cfd8dc" stroke-width="1"/><line x1="5" y1="19" x2="18.5" y2="5.5" stroke="#eceff1" stroke-width="1.8" stroke-linecap="round"/><polygon points="20,4 15.5,5.2 18.8,8.5" fill="#cfd8dc" stroke="#263238" stroke-width="0.9"/><polygon points="4,18 6,20 7.5,18.5 5.5,16.5" fill="#e53935"/>`,
    tailor: `<rect x="6" y="3.5" width="10" height="2.8" rx="1" fill="#d7995b" stroke="#4e342e" stroke-width="1.2"/><rect x="6" y="17.7" width="10" height="2.8" rx="1" fill="#d7995b" stroke="#4e342e" stroke-width="1.2"/><rect x="7.3" y="6.3" width="7.4" height="11.4" fill="#e53935" stroke="#7f0000" stroke-width="1.1"/><path d="M7.5,9.5 H14.5 M7.5,12.2 H14.5 M7.5,15 H14.5" stroke="#ffcdd2" stroke-width="0.9"/><path d="M14.7,13 C18,13 17,18 19.5,17" fill="none" stroke="#e53935" stroke-width="1.3"/><line x1="18.5" y1="19.5" x2="20.5" y2="7" stroke="#eceff1" stroke-width="1.5" stroke-linecap="round"/>`,
    armorer: `<path d="M8.5,4 L5,6 L3.5,10 L6.5,11 L7,9.5 V16.5 L5.8,20 H18.2 L17,16.5 V9.5 L17.5,11 L20.5,10 L19,6 L15.5,4 L13.8,6.5 H10.2 Z" fill="#cfd8dc" stroke="#263238" stroke-width="1.4" stroke-linejoin="round"/><line x1="12" y1="6.5" x2="12" y2="19.5" stroke="#78909c" stroke-width="1.2"/><line x1="7" y1="16.2" x2="17" y2="16.2" stroke="#37474f" stroke-width="1.2"/>`,

    // Walls & Construction Tools
    tool_freehand: `<path d="M2.5,10 C5.5,6 8.5,6 12,10 C15.5,14 18.5,14 21.5,10" fill="none" stroke="#01579b" stroke-width="3.6" stroke-linecap="round"/><path d="M2.5,10 C5.5,6 8.5,6 12,10 C15.5,14 18.5,14 21.5,10" fill="none" stroke="#4fc3f7" stroke-width="2" stroke-linecap="round"/><path d="M2.5,15.5 C5.5,11.5 8.5,11.5 12,15.5 C15.5,19.5 18.5,19.5 21.5,15.5" fill="none" stroke="#01579b" stroke-width="3.6" stroke-linecap="round"/><path d="M2.5,15.5 C5.5,11.5 8.5,11.5 12,15.5 C15.5,19.5 18.5,19.5 21.5,15.5" fill="none" stroke="#b3e5fc" stroke-width="2" stroke-linecap="round"/>`,
    tool_line: `<g transform="rotate(-45 12 12)"><rect x="2.5" y="8.5" width="19" height="7" rx="1.2" fill="#ffd54f" stroke="#4e342e" stroke-width="1.4"/><path d="M6,8.5 V11.5 M9,8.5 V10.8 M12,8.5 V12 M15,8.5 V10.8 M18,8.5 V11.5" stroke="#4e342e" stroke-width="1.2" stroke-linecap="round"/></g>`,
    tool_box: `<rect x="4" y="4" width="16" height="16" rx="1.5" fill="none" stroke="#263238" stroke-width="4.2"/><rect x="4" y="4" width="16" height="16" rx="1.5" fill="none" stroke="#eceff1" stroke-width="2.2"/>`,
    tool_circle: `<circle cx="12" cy="12" r="8" fill="none" stroke="#5c0000" stroke-width="4.4"/><circle cx="12" cy="12" r="8" fill="none" stroke="#ff5252" stroke-width="2.4"/>`,
    tool_ramp: `<polygon points="3,19.5 20.5,19.5 20.5,6.5" fill="#cfd8dc" stroke="#263238" stroke-width="1.5" stroke-linejoin="round"/><line x1="9" y1="19.5" x2="9" y2="15" stroke="#546e7a" stroke-width="1.1"/><line x1="15" y1="19.5" x2="15" y2="10.6" stroke="#546e7a" stroke-width="1.1"/><path d="M4,13.5 L16,4.5 M12.5,4.3 H16.3 V8" fill="none" stroke="#ffd54f" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>`,
    gatehouse: `<path d="M4,20.5 V9.5 A8,7.5 0 0 1 20,9.5 V20.5 Z" fill="#90a4ae" stroke="#263238" stroke-width="1.4"/><path d="M6.5,20.5 V10.5 A5.5,5 0 0 1 17.5,10.5 V20.5 Z" fill="#8d5524" stroke="#3e2723" stroke-width="1.3"/><line x1="12" y1="5.8" x2="12" y2="20.5" stroke="#3e2723" stroke-width="1.3"/><circle cx="10" cy="14.5" r="0.9" fill="#ffd54f"/><circle cx="14" cy="14.5" r="0.9" fill="#ffd54f"/>`,
    tower: `<path d="M6,20.5 L7.2,8 H6 V4 H9 V6 H10.8 V4 H13.2 V6 H15 V4 H18 V8 H16.8 L18,20.5 Z" fill="#b0bec5" stroke="#263238" stroke-width="1.4" stroke-linejoin="round"/><line x1="7.2" y1="8.5" x2="16.8" y2="8.5" stroke="#546e7a" stroke-width="1.1"/><rect x="10.8" y="11" width="2.4" height="4.5" rx="1" fill="#263238"/>`,
    wall_brick: `<rect x="3" y="5" width="18" height="14" rx="1.2" fill="#b0bec5" stroke="#263238" stroke-width="1.4"/><path d="M3,9.7 H21 M3,14.3 H21 M12,5 V9.7 M7.5,9.7 V14.3 M16.5,9.7 V14.3 M12,14.3 V19" stroke="#37474f" stroke-width="1.3"/>`,
    wall_ramp: `<g transform="rotate(14 12 12)"><path d="M7.5,3 V21 M16.5,3 V21 M7.5,6.5 H16.5 M7.5,10.2 H16.5 M7.5,13.9 H16.5 M7.5,17.6 H16.5" stroke="#3e2723" stroke-width="3" stroke-linecap="round"/><path d="M7.5,3 V21 M16.5,3 V21 M7.5,6.5 H16.5 M7.5,10.2 H16.5 M7.5,13.9 H16.5 M7.5,17.6 H16.5" stroke="#d7995b" stroke-width="1.5" stroke-linecap="round"/></g>`,
    bomb: `<circle cx="10.5" cy="14" r="6.8" fill="#263238" stroke="#cfd8dc" stroke-width="1"/><path d="M7,11 A4.2,4.2 0 0 1 10.5,9.2" fill="none" stroke="#90a4ae" stroke-width="1.3" stroke-linecap="round"/><rect x="13" y="6.8" width="3.4" height="2.4" transform="rotate(35 14.7 8)" fill="#546e7a" stroke="#263238" stroke-width="0.9"/><path d="M15.5,7.2 C17,5.2 18.5,6 19.5,4.8" fill="none" stroke="#d7a167" stroke-width="1.4" stroke-linecap="round"/><polygon points="19.5,2 20.3,4 22.3,4.5 20.5,5.6 20.8,7.6 19.3,6.2 17.5,7 18.3,5.1 17,3.8 18.9,3.8" fill="#ffca28" stroke="#e65100" stroke-width="0.6"/>`,
    repair_tools: `<line x1="5" y1="19" x2="16.5" y2="7.5" stroke="#3e2723" stroke-width="3" stroke-linecap="round"/><line x1="5" y1="19" x2="16.5" y2="7.5" stroke="#b57c43" stroke-width="1.6" stroke-linecap="round"/><path d="M13.5,4.5 L19.5,10.5 L17.8,12.2 L15.2,9.6 L13.5,7.8 L11.8,6.2 Z" fill="#cfd8dc" stroke="#263238" stroke-width="1.1" stroke-linejoin="round"/><path d="M8.8,4.8 A3.3,3.3 0 0 0 6.5,9.5 L15.5,18.5 A1.6,1.6 0 0 0 17.8,16.2 L8.8,7.2" fill="#eceff1" stroke="#263238" stroke-width="1.2" stroke-linejoin="round"/>`,

    // Mercenaries, Armor, Mounts & Siege Engines
    cloth: `<path d="M8,4 L3,7 L5,10.5 L7.5,9 V19.5 H16.5 V9 L19,10.5 L21,7 L16,4 C14.8,5.8 9.2,5.8 8,4 Z" fill="#f5f5f5" stroke="#37474f" stroke-width="1.4" stroke-linejoin="round"/>`,
    leather: `<path d="M7,4 H13.5 V13.5 L18.5,15.5 C19.8,16 20,18.8 18.5,19.5 H6.5 V16.5 L7,14 Z" fill="#8d5524" stroke="#3e2723" stroke-width="1.4" stroke-linejoin="round"/><line x1="6.5" y1="18" x2="19.3" y2="18" stroke="#3e2723" stroke-width="1.4"/><rect x="11" y="7" width="2.2" height="2" fill="#ffd54f" stroke="#3e2723" stroke-width="0.7"/>`,
    horse: `<path d="M4,12.5 C5,10.5 7,10.5 11.5,10.5 L14.5,5.5 L16.2,4 L16.8,5.8 L19.8,7.8 L18.8,9.4 L16.5,8.8 L15.5,13.5 L16.5,19.5 H14.5 L13.5,14.8 H9 L8,19.5 H6 L7,13.8 L4.5,15.5 Z" fill="#9c5d2b" stroke="#3e2723" stroke-width="1.3" stroke-linejoin="round"/>`,
    dismount: `<ellipse cx="8.5" cy="9.5" rx="2.4" ry="4" transform="rotate(-10 8.5 9.5)" fill="#f5e6cc" stroke="#3e2723" stroke-width="1.2"/><circle cx="9" cy="15.8" r="1.7" fill="#f5e6cc" stroke="#3e2723" stroke-width="1.2"/><ellipse cx="15.5" cy="12" rx="2.4" ry="4" transform="rotate(10 15.5 12)" fill="#f5e6cc" stroke="#3e2723" stroke-width="1.2"/><circle cx="15" cy="18.3" r="1.7" fill="#f5e6cc" stroke="#3e2723" stroke-width="1.2"/>`,
    wagon: `<polygon points="3,8 17.5,8 16,14.5 4.5,14.5" fill="#c58b59" stroke="#3e2723" stroke-width="1.4" stroke-linejoin="round"/><line x1="17.5" y1="11.5" x2="21.5" y2="10.5" stroke="#3e2723" stroke-width="1.8" stroke-linecap="round"/><circle cx="7" cy="17.2" r="2.8" fill="#8d6e63" stroke="#3e2723" stroke-width="1.4"/><circle cx="14.5" cy="17.2" r="2.8" fill="#8d6e63" stroke="#3e2723" stroke-width="1.4"/>`,
    grunt: `<path d="M5,14 C5,8.5 8,5.5 12.2,5.5 C16.4,5.5 19,8.5 19,14 Z" fill="#689f38" stroke="#1b5e20" stroke-width="1.4"/><path d="M3,14 H21 C20,16.2 16.5,17 12,17 C7.5,17 4,16.2 3,14 Z" fill="#8bc34a" stroke="#1b5e20" stroke-width="1.3"/><path d="M8.5,10 A4.5,4.5 0 0 1 13,7.5" fill="none" stroke="#dcedc8" stroke-width="1.2" stroke-linecap="round"/>`,
    slinger: `<path d="M5,6 C8,11 8,16 12,17.5 C16,16 16,11 19,6" fill="none" stroke="#4e342e" stroke-width="3" stroke-linecap="round"/><path d="M5,6 C8,11 8,16 12,17.5 C16,16 16,11 19,6" fill="none" stroke="#d7a167" stroke-width="1.5" stroke-linecap="round"/><ellipse cx="12" cy="17.2" rx="4.2" ry="2.4" fill="#8d5524" stroke="#3e2723" stroke-width="1.3"/><circle cx="12" cy="15.8" r="2.2" fill="#cfd8dc" stroke="#37474f" stroke-width="1.1"/>`,
    spy: `<path d="M6.5,10 L8.5,4.5 L12,5.5 L15.5,4.5 L17.5,10 Z" fill="#37474f" stroke="#111" stroke-width="1.3" stroke-linejoin="round"/><ellipse cx="12" cy="10.2" rx="9" ry="2" fill="#455a64" stroke="#111" stroke-width="1.3"/><path d="M6,20 L8,13 H16 L18,20 Z" fill="#263238" stroke="#cfd8dc" stroke-width="1" stroke-linejoin="round"/><rect x="8.5" y="12.2" width="7" height="2.6" rx="1.2" fill="#111"/><circle cx="10.3" cy="13.5" r="0.8" fill="#ffd54f"/><circle cx="13.7" cy="13.5" r="0.8" fill="#ffd54f"/>`,
    thug: `<path d="M2.5,9.5 H21.5" stroke="#eceff1" stroke-width="2" stroke-linecap="round"/><path d="M3.5,9.5 H10.8 L10,14.8 C9.8,16 8.5,16.5 6.8,16.5 C5,16.5 3.8,15.5 3.5,13.8 Z" fill="#212121" stroke="#eceff1" stroke-width="1.2" stroke-linejoin="round"/><path d="M13.2,9.5 H20.5 L20.5,13.8 C20.2,15.5 19,16.5 17.2,16.5 C15.5,16.5 14.2,16 14,14.8 Z" fill="#212121" stroke="#eceff1" stroke-width="1.2" stroke-linejoin="round"/><line x1="5.2" y1="14.5" x2="8.2" y2="11" stroke="#90a4ae" stroke-width="1.2" stroke-linecap="round"/><line x1="15" y1="14.5" x2="18" y2="11" stroke="#90a4ae" stroke-width="1.2" stroke-linecap="round"/>`,
    brute: `<path d="M3.5,20 C3.5,14.5 6.5,12 8.5,11.5 C7.8,9.5 8.5,4.5 12,4.5 C15.5,4.5 16.2,9.5 15.5,11.5 C17.5,12 20.5,14.5 20.5,20 Z" fill="#37474f" stroke="#cfd8dc" stroke-width="1.1" stroke-linejoin="round"/><rect x="9" y="8.2" width="6" height="3.2" rx="1.2" fill="#90a4ae"/><circle cx="10.6" cy="9.8" r="0.8" fill="#111"/><circle cx="13.4" cy="9.8" r="0.8" fill="#111"/><ellipse cx="12" cy="13" rx="2.5" ry="1.8" fill="#78909c"/>`,
    assassin: `<path d="M17.5,8.5 L21.5,7 L20,10.2 L21.5,12 L17.5,10.8" fill="#e53935" stroke="#7f0000" stroke-width="0.9" stroke-linejoin="round"/><circle cx="11.5" cy="12" r="7.8" fill="#263238" stroke="#b0bec5" stroke-width="1.2"/><rect x="6.5" y="9.5" width="10" height="3.6" rx="1.8" fill="#ffcc80" stroke="#111" stroke-width="1"/><circle cx="9.5" cy="11.3" r="0.9" fill="#111"/><circle cx="13.5" cy="11.3" r="0.9" fill="#111"/>`,
    feather: `<path d="M5,20 C8,16 12,11 19,4" fill="none" stroke="#4e342e" stroke-width="1.6" stroke-linecap="round"/><path d="M19.5,3.5 C14,4 9.5,8 8,14.5 L11,13.5 L9.5,16 C14.5,15 19,10 19.5,3.5 Z" fill="#ffffff" stroke="#37474f" stroke-width="1.2" stroke-linejoin="round"/><path d="M19.5,3.5 C16.5,4 14,5.5 12.5,8 L16.5,8.5 C18.2,7 19.2,5.2 19.5,3.5 Z" fill="#ef5350"/><line x1="8" y1="16.5" x2="16.5" y2="6.5" stroke="#90a4ae" stroke-width="1" stroke-linecap="round"/>`,
    crown: `<polygon points="3.5,18.5 4.5,8 9,12.5 12,5.5 15,12.5 19.5,8 20.5,18.5" fill="#ffd54f" stroke="#7f5200" stroke-width="1.4" stroke-linejoin="round"/><rect x="3.5" y="16" width="17" height="3" rx="0.8" fill="#ffb300" stroke="#7f5200" stroke-width="1.2"/><circle cx="12" cy="14" r="1.3" fill="#e53935"/><circle cx="7.5" cy="14.5" r="1" fill="#29b6f6"/><circle cx="16.5" cy="14.5" r="1" fill="#29b6f6"/>`,
    siege_shield: `<rect x="5.5" y="3.5" width="13" height="15" rx="1.5" fill="#ffd54f" stroke="#4e342e" stroke-width="1.5"/><rect x="7.2" y="5.2" width="9.6" height="11.6" fill="#ffca28" stroke="#8d6e63" stroke-width="1"/><rect x="9.5" y="7.5" width="5" height="1.8" rx="0.6" fill="#3e2723"/><circle cx="8.5" cy="19.5" r="1.8" fill="#6d4c41" stroke="#263238" stroke-width="1.1"/><circle cx="15.5" cy="19.5" r="1.8" fill="#6d4c41" stroke="#263238" stroke-width="1.1"/>`,
    ballista: `<line x1="4" y1="18.5" x2="15" y2="14" stroke="#4e342e" stroke-width="2.4" stroke-linecap="round"/><circle cx="7.5" cy="18.8" r="2.3" fill="#8d6e63" stroke="#263238" stroke-width="1.2"/><path d="M8,6 C13,6.5 17.5,11 18,16" fill="none" stroke="#b57c43" stroke-width="2.2" stroke-linecap="round"/><line x1="6.5" y1="14.5" x2="19.5" y2="5.5" stroke="#eceff1" stroke-width="2" stroke-linecap="round"/><polygon points="21,4.5 16.8,5.3 19.2,8.5" fill="#cfd8dc" stroke="#263238" stroke-width="0.9"/>`,
    catapult: `<line x1="3" y1="17.5" x2="20.5" y2="17.5" stroke="#4e342e" stroke-width="2.6" stroke-linecap="round"/><line x1="13.5" y1="17.5" x2="13.5" y2="9.5" stroke="#6d4c41" stroke-width="2.4" stroke-linecap="round"/><line x1="15.5" y1="16.5" x2="6.5" y2="7.5" stroke="#b57c43" stroke-width="2.2" stroke-linecap="round"/><circle cx="5.8" cy="6.5" r="2.4" fill="#cfd8dc" stroke="#263238" stroke-width="1.2"/><circle cx="7" cy="18.8" r="2.3" fill="#8d6e63" stroke="#263238" stroke-width="1.2"/><circle cx="17" cy="18.8" r="2.3" fill="#8d6e63" stroke="#263238" stroke-width="1.2"/>`,
    mangonel: `<line x1="3" y1="18" x2="18.5" y2="18" stroke="#4e342e" stroke-width="2.4" stroke-linecap="round"/><line x1="12" y1="17.5" x2="6" y2="11" stroke="#b57c43" stroke-width="2.2" stroke-linecap="round"/><circle cx="6.5" cy="19" r="2.1" fill="#8d6e63" stroke="#263238" stroke-width="1.1"/><circle cx="15" cy="19" r="2.1" fill="#8d6e63" stroke="#263238" stroke-width="1.1"/><circle cx="13.5" cy="6.5" r="1.8" fill="#cfd8dc" stroke="#263238" stroke-width="1"/><circle cx="18.5" cy="5" r="1.7" fill="#cfd8dc" stroke="#263238" stroke-width="1"/><circle cx="19.5" cy="9.5" r="1.6" fill="#cfd8dc" stroke="#263238" stroke-width="1"/>`,
    trebuchet: `<path d="M5,20 L11.5,8.5 L17,20 M3.5,20 H19.5" fill="none" stroke="#4e342e" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/><line x1="5.5" y1="12.5" x2="19.5" y2="4.5" stroke="#c58b59" stroke-width="2.2" stroke-linecap="round"/><rect x="4" y="13" width="3.6" height="4" rx="0.6" fill="#78909c" stroke="#263238" stroke-width="1.1"/><circle cx="20" cy="7.8" r="1.6" fill="#cfd8dc" stroke="#263238" stroke-width="1"/>`,
    ram: `<polygon points="4,10.5 11.5,5 19,10.5" fill="#8d5524" stroke="#3e2723" stroke-width="1.3" stroke-linejoin="round"/><rect x="4.5" y="11.5" width="13.5" height="3.6" rx="1" fill="#c58b59" stroke="#3e2723" stroke-width="1.2"/><path d="M17.5,11 H20.8 L21.5,13.3 L20.8,15.5 H17.5 Z" fill="#cfd8dc" stroke="#263238" stroke-width="1.2" stroke-linejoin="round"/><circle cx="7.5" cy="18.2" r="2.3" fill="#6d4c41" stroke="#263238" stroke-width="1.2"/><circle cx="15.5" cy="18.2" r="2.3" fill="#6d4c41" stroke="#263238" stroke-width="1.2"/>`,
    siege_tower: `<polygon points="7,17.5 8,4.5 15,4.5 16,17.5" fill="#b57c43" stroke="#3e2723" stroke-width="1.4" stroke-linejoin="round"/><line x1="7.6" y1="9" x2="15.4" y2="9" stroke="#4e342e" stroke-width="1.2"/><line x1="7.3" y1="13.2" x2="15.7" y2="13.2" stroke="#4e342e" stroke-width="1.2"/><line x1="15" y1="5.2" x2="20.5" y2="7.2" stroke="#d7995b" stroke-width="2" stroke-linecap="round"/><circle cx="8.8" cy="19.2" r="2.1" fill="#6d4c41" stroke="#263238" stroke-width="1.2"/><circle cx="14.5" cy="19.2" r="2.1" fill="#6d4c41" stroke="#263238" stroke-width="1.2"/>`,

    // HUD Status, Unit Stats, Cursors & Controls
    hammer: `<line x1="5.5" y1="19.5" x2="15" y2="10" stroke="#3e2723" stroke-width="3.4" stroke-linecap="round"/><line x1="5.5" y1="19.5" x2="15" y2="10" stroke="#c58b59" stroke-width="1.8" stroke-linecap="round"/><path d="M11.5,5 L19.5,13 L17.3,15.2 L13,10.9 L10.8,8.7 C9.5,7.4 8.2,7.5 7,8.2 C7.8,6.2 9.5,5 11.5,5 Z" fill="#cfd8dc" stroke="#263238" stroke-width="1.3" stroke-linejoin="round"/>`,
    cancel: `<circle cx="12" cy="12" r="8.5" fill="none" stroke="#5c0000" stroke-width="4.2"/><line x1="6.2" y1="6.2" x2="17.8" y2="17.8" stroke="#5c0000" stroke-width="4.2"/><circle cx="12" cy="12" r="8.5" fill="none" stroke="#ff5252" stroke-width="2.4"/><line x1="6.2" y1="6.2" x2="17.8" y2="17.8" stroke="#ff5252" stroke-width="2.4"/>`,
    undo: `<path d="M9,6 L4,10.5 L9,15 M4.5,10.5 H14.5 A5,5 0 0 1 14.5,20.5 H10" fill="none" stroke="#3e2723" stroke-width="3.8" stroke-linecap="round" stroke-linejoin="round"/><path d="M9,6 L4,10.5 L9,15 M4.5,10.5 H14.5 A5,5 0 0 1 14.5,20.5 H10" fill="none" stroke="#ffffff" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/>`,
    population: `<circle cx="15.5" cy="8.2" r="2.8" fill="#b0bec5" stroke="#263238" stroke-width="1.2"/><path d="M12,18.5 C12,15 13.8,13 16,13 C18.5,13 20.5,15 20.5,18.5 Z" fill="#b0bec5" stroke="#263238" stroke-width="1.2"/><circle cx="9.2" cy="7.8" r="3.2" fill="#eceff1" stroke="#263238" stroke-width="1.3"/><path d="M3.5,19.5 C3.5,15.2 6,13 9.2,13 C12.4,13 15,15.2 15,19.5 Z" fill="#eceff1" stroke="#263238" stroke-width="1.3"/>`,
    idle: `<path d="M13,4.5 H19.5 L13.5,11 H20 M5,13.5 H10.5 L5.5,19 H11" fill="none" stroke="#0d47a1" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/><path d="M13,4.5 H19.5 L13.5,11 H20 M5,13.5 H10.5 L5.5,19 H11" fill="none" stroke="#90caf9" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>`,
    swords_crossed: `<path d="M4.5,19.5 L8,16 M5.5,14.5 L9.5,18.5" stroke="#ffd54f" stroke-width="2.2" stroke-linecap="round"/><polygon points="7.5,15 19.5,3.5 20.5,4.5 9,16.5" fill="#eceff1" stroke="#263238" stroke-width="1.1" stroke-linejoin="round"/><path d="M19.5,19.5 L16,16 M18.5,14.5 L14.5,18.5" stroke="#ffd54f" stroke-width="2.2" stroke-linecap="round"/><polygon points="16.5,15 4.5,3.5 3.5,4.5 15,16.5" fill="#cfd8dc" stroke="#263238" stroke-width="1.1" stroke-linejoin="round"/>`,
    dice: `<rect x="3.5" y="3.5" width="17" height="17" rx="3" fill="#ffffff" stroke="#263238" stroke-width="1.5"/><circle cx="8" cy="8" r="1.4" fill="#263238"/><circle cx="16" cy="8" r="1.4" fill="#263238"/><circle cx="12" cy="12" r="1.4" fill="#c62828"/><circle cx="8" cy="16" r="1.4" fill="#263238"/><circle cx="16" cy="16" r="1.4" fill="#263238"/>`,
    key: `<path d="M11.5,12 H20.5 M17,12 V16 M19.8,12 V15" stroke="#6d4300" stroke-width="3.4" stroke-linecap="round"/><path d="M11.5,12 H20.5 M17,12 V16 M19.8,12 V15" stroke="#ffd54f" stroke-width="1.8" stroke-linecap="round"/><circle cx="7.8" cy="12" r="4.3" fill="#ffd54f" stroke="#6d4300" stroke-width="1.4"/><circle cx="7.8" cy="12" r="1.6" fill="#6d4300"/>`,
    lock_closed: `<path d="M8,11 V7.5 A4,4 0 0 1 16,7.5 V11" fill="none" stroke="#263238" stroke-width="3.2"/><path d="M8,11 V7.5 A4,4 0 0 1 16,7.5 V11" fill="none" stroke="#cfd8dc" stroke-width="1.6"/><rect x="5" y="10.5" width="14" height="10" rx="2" fill="#ffd54f" stroke="#6d4300" stroke-width="1.4"/><circle cx="12" cy="14.8" r="1.3" fill="#4e342e"/><line x1="12" y1="15.8" x2="12" y2="18" stroke="#4e342e" stroke-width="1.5" stroke-linecap="round"/>`,
    lock_open: `<path d="M8,11 V6.5 A4,4 0 0 1 16,6.5 V8" fill="none" stroke="#263238" stroke-width="3.2" stroke-linecap="round"/><path d="M8,11 V6.5 A4,4 0 0 1 16,6.5 V8" fill="none" stroke="#eceff1" stroke-width="1.6" stroke-linecap="round"/><rect x="5" y="10.5" width="14" height="10" rx="2" fill="#cfd8dc" stroke="#37474f" stroke-width="1.4"/><circle cx="12" cy="14.8" r="1.3" fill="#263238"/><line x1="12" y1="15.8" x2="12" y2="18" stroke="#263238" stroke-width="1.5" stroke-linecap="round"/>`,
    aggro_on: `<circle cx="12" cy="12" r="8.8" fill="#ef5350" stroke="#5c0000" stroke-width="1.4"/><path d="M6.8,8.2 L10.5,10 M17.2,8.2 L13.5,10" stroke="#3e0000" stroke-width="1.6" stroke-linecap="round"/><circle cx="9" cy="11.3" r="1.2" fill="#210000"/><circle cx="15" cy="11.3" r="1.2" fill="#210000"/><path d="M8.5,16.5 C10,14.5 14,14.5 15.5,16.5" fill="none" stroke="#3e0000" stroke-width="1.6" stroke-linecap="round"/>`,
    aggro_off: `<circle cx="12" cy="12" r="8.8" fill="#ffd54f" stroke="#6d4300" stroke-width="1.4"/><path d="M7.2,10.5 Q9,12.2 10.8,10.5 M13.2,10.5 Q15,12.2 16.8,10.5" fill="none" stroke="#4e342e" stroke-width="1.5" stroke-linecap="round"/><path d="M8.5,15 Q12,17.5 15.5,15" fill="none" stroke="#4e342e" stroke-width="1.5" stroke-linecap="round"/>`,
    aggro_mixed: `<circle cx="12" cy="12" r="8.8" fill="#ffe082" stroke="#6d4300" stroke-width="1.4"/><circle cx="9" cy="10.5" r="1.2" fill="#3e2723"/><circle cx="15" cy="10.5" r="1.2" fill="#3e2723"/><line x1="8.5" y1="15.5" x2="15.5" y2="15.5" stroke="#3e2723" stroke-width="1.6" stroke-linecap="round"/>`,
    reset: `<path d="M18.5,9.5 A7,7 0 0 0 6.2,8 M5.5,4.8 V8.5 H9.2 M5.5,14.5 A7,7 0 0 0 17.8,16 M18.5,19.2 V15.5 H14.8" fill="none" stroke="#01579b" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/><path d="M18.5,9.5 A7,7 0 0 0 6.2,8 M5.5,4.8 V8.5 H9.2 M5.5,14.5 A7,7 0 0 0 17.8,16 M18.5,19.2 V15.5 H14.8" fill="none" stroke="#b3e5fc" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>`,
    target: `<circle cx="12" cy="12" r="8.8" fill="#e53935" stroke="#5c0000" stroke-width="1.3"/><circle cx="12" cy="12" r="5.8" fill="#ffffff"/><circle cx="12" cy="12" r="2.8" fill="#e53935"/>`,
    speed: `<circle cx="15.5" cy="5" r="2.1" fill="#ffd54f" stroke="#4e342e" stroke-width="1.1"/><path d="M9.5,9.5 L13.5,8.2 L16,11.2 L18.8,10.5 M13,8.8 L11,13.8 L15,16 L16.2,20 M11,13.8 L7.5,15.5 L5,19" fill="none" stroke="#3e2723" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/><path d="M9.5,9.5 L13.5,8.2 L16,11.2 L18.8,10.5 M13,8.8 L11,13.8 L15,16 L16.2,20 M11,13.8 L7.5,15.5 L5,19" fill="none" stroke="#ffd54f" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/><path d="M3,9 H6.5 M2.5,12.2 H5.5" stroke="#b3e5fc" stroke-width="1.3" stroke-linecap="round"/>`,
    skull: `<path d="M12,3.5 C7.5,3.5 5,6.5 5,10.8 C5,13.5 6.3,15.3 8,16.3 V19.5 H16 V16.3 C17.7,15.3 19,13.5 19,10.8 C19,6.5 16.5,3.5 12,3.5 Z" fill="#f5f5f5" stroke="#263238" stroke-width="1.4" stroke-linejoin="round"/><circle cx="9.2" cy="11" r="1.8" fill="#263238"/><circle cx="14.8" cy="11" r="1.8" fill="#263238"/><polygon points="12,13 11,14.8 13,14.8" fill="#263238"/><path d="M10.5,17.2 V19.5 M13.5,17.2 V19.5" stroke="#263238" stroke-width="1.2"/>`,
    damage: `<polygon points="12,2 14.6,7.2 20.5,5.5 17.5,10.8 22,14.5 16.2,15.8 17.5,21.5 12.5,17.8 8.2,21.5 8.8,15.8 3,15.2 7.2,11.2 4.2,6 10,7.5" fill="#ff5722" stroke="#7f0000" stroke-width="1.2" stroke-linejoin="round"/><polygon points="12,6.5 13.5,9.8 17,9.2 15,12 17.5,14.2 14,14.8 14.5,18 12,15.8 9.8,17.8 10,14.5 6.8,14 9.5,11.8 8,9 11,9.8" fill="#ffee58"/>`,
    cooldown: `<path d="M10,3 H14 M12,3 V5.5 M17.2,6.2 L18.8,4.8" stroke="#263238" stroke-width="2.2" stroke-linecap="round"/><circle cx="12" cy="13.5" r="7.5" fill="#ffffff" stroke="#37474f" stroke-width="1.6"/><polyline points="12,9 12,13.5 15.5,13.5" fill="none" stroke="#c62828" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>`,
    windup: `<rect x="5.5" y="3" width="13" height="2.2" rx="0.8" fill="#8d5524" stroke="#3e2723" stroke-width="1.1"/><rect x="5.5" y="18.8" width="13" height="2.2" rx="0.8" fill="#8d5524" stroke="#3e2723" stroke-width="1.1"/><path d="M7,5.2 C7,9.5 11,10.8 11,12 C11,13.2 7,14.5 7,18.8 H17 C17,14.5 13,13.2 13,12 C13,10.8 17,9.5 17,5.2 Z" fill="#e1f5fe" stroke="#37474f" stroke-width="1.3"/><polygon points="8.5,7.5 15.5,7.5 12,11.3" fill="#ffb300"/><polygon points="8.2,18.2 15.8,18.2 12,14.8" fill="#ffb300"/>`,
    warning: `<polygon points="12,3 21.5,19.8 2.5,19.8" fill="#ffca28" stroke="#4e342e" stroke-width="1.5" stroke-linejoin="round"/><line x1="12" y1="9" x2="12" y2="14.2" stroke="#263238" stroke-width="2.1" stroke-linecap="round"/><circle cx="12" cy="17.2" r="1.2" fill="#263238"/>`,

    // Existing WEAPON_SVGS (reused everywhere including Market)
    "Spear": `<line x1="4" y1="20" x2="18" y2="6" stroke="#8d6e63" stroke-width="2" stroke-linecap="round"/><polygon points="17,7 22,2 17,11" fill="#cfd8dc" stroke="#90a4ae" stroke-width="0.5"/>`,
    "Pike": `<line x1="2" y1="22" x2="20" y2="4" stroke="#8d6e63" stroke-width="2" stroke-linecap="round"/><polygon points="19,5 23,1 19,9" fill="#cfd8dc" stroke="#90a4ae" stroke-width="0.5"/>`,
    "Halberd": `<line x1="5" y1="21" x2="14" y2="8" stroke="#8d6e63" stroke-width="2" stroke-linecap="round"/><polygon points="13,9 21,1 15,11" fill="#cfd8dc" stroke="#90a4ae" stroke-width="0.5"/><path d="M12,7 Q8,6 10,12 Q14,11 12,7 Z" fill="#cfd8dc" stroke="#90a4ae" stroke-width="0.5"/><polygon points="14,10 18,13 15,14" fill="#cfd8dc" stroke="#90a4ae" stroke-width="0.5"/>`,
    "Sword": `<line x1="5" y1="19" x2="9" y2="15" stroke="#5d4037" stroke-width="2" stroke-linecap="round"/><line x1="6" y1="14" x2="10" y2="18" stroke="#fbc02d" stroke-width="2" stroke-linecap="round"/><polygon points="9,15 21,3 15,9" fill="#cfd8dc" stroke="#90a4ae" stroke-width="0.5"/>`,
    "Mace": `<line x1="6" y1="22" x2="16" y2="12" stroke="#8d6e63" stroke-width="2" stroke-linecap="round"/><circle cx="16" cy="12" r="3.5" fill="#cfd8dc" stroke="#90a4ae" stroke-width="0.5"/><polygon points="16,8.5 17,6 15,6" fill="#cfd8dc"/><polygon points="16,15.5 17,18 15,18" fill="#cfd8dc"/><polygon points="19.5,12 22,11 22,13" fill="#cfd8dc"/><polygon points="12.5,12 10,11 10,13" fill="#cfd8dc"/><polygon points="18.5,9.5 21,7 19.5,7" fill="#cfd8dc"/>`,
    "Poleaxe": `<line x1="5" y1="21" x2="14" y2="8" stroke="#8d6e63" stroke-width="2" stroke-linecap="round"/><polygon points="13,9 18,3 15,11" fill="#cfd8dc" stroke="#90a4ae" stroke-width="0.5"/><path d="M12,7 Q8,6 10,12 Q14,11 12,7 Z" fill="#cfd8dc" stroke="#90a4ae" stroke-width="0.5"/><rect x="14" y="8" width="3" height="4" transform="rotate(45 14 8)" fill="#cfd8dc" stroke="#90a4ae" stroke-width="0.5"/>`,
    "Crossbow": `<line x1="12" y1="20" x2="12" y2="6" stroke="#5d4037" stroke-width="3" stroke-linecap="round"/><path d="M4,10 Q12,6 20,10" fill="none" stroke="#8d6e63" stroke-width="2"/><line x1="4" y1="10" x2="12" y2="14" stroke="#90a4ae" stroke-width="1"/><line x1="20" y1="10" x2="12" y2="14" stroke="#90a4ae" stroke-width="1"/><line x1="12" y1="14" x2="12" y2="2" stroke="#cfd8dc" stroke-width="2"/><polygon points="12,2 10,6 14,6" fill="#cfd8dc"/>`,
    "Short Bow": `<path d="M16,3 Q20,12 16,21" fill="none" stroke="#8d6e63" stroke-width="2.5" stroke-linecap="round"/><polyline points="16,3 8,12 16,21" fill="none" stroke="#90a4ae" stroke-width="1"/><line x1="4" y1="12" x2="22" y2="12" stroke="#cfd8dc" stroke-width="2"/><polygon points="22,12 18,10 18,14" fill="#cfd8dc"/>`,
    "Longbow": `<path d="M16,1 Q22,12 16,23" fill="none" stroke="#8d6e63" stroke-width="3" stroke-linecap="round"/><polyline points="16,1 6,12 16,23" fill="none" stroke="#90a4ae" stroke-width="1"/><line x1="2" y1="12" x2="24" y2="12" stroke="#cfd8dc" stroke-width="2.5"/><polygon points="24,12 19,9 19,15" fill="#cfd8dc"/>`,
    "Peasant": `<circle cx="12" cy="8" r="4" fill="#f5d0b5" stroke="#8d6e63" stroke-width="1"/><path d="M8,22 L8,14 Q12,12 16,14 L16,22" fill="#a1887f" stroke="#5d4037" stroke-width="1"/>`,
    "King": `<path d="M4,20 L4,10 L8,14 L12,8 L16,14 L20,10 L20,20 Z" fill="#ffd700" stroke="#b8860b" stroke-width="1"/>`
};

const GAME_ICON_ALIASES = {
    // Resources & luxuries
    "premium_food": "bread",
    "Fine Wares": "fine_wares",
    "chain": "iron",
    "plate": "shield",
    // Weapons & mercenaries
    "Axe": "axe",
    "Grunt": "grunt",
    "Thug": "thug",
    "Brute": "brute",
    "Slinger": "slinger",
    "Spy": "spy",
    "Assassin": "assassin",
    "Doppelsoldner": "feather",
    "RoyalKnight": "crown",
    // Siege units
    "Shield": "siege_shield",
    "siege_shield": "siege_shield",
    "Ballista": "ballista",
    "siege_ballista": "ballista",
    "Catapult": "catapult",
    "siege_catapult": "catapult",
    "Trebuchet": "trebuchet",
    "siege_trebuchet": "trebuchet",
    "Mangonel": "mangonel",
    "siege_mangonel": "mangonel",
    "Ram": "ram",
    "siege_ram": "ram",
    "SiegeTower": "siege_tower",
    "Siege Tower": "siege_tower",
    // Buildings & fortifications
    "farm": "food",
    "woodcutter": "wood",
    "mine": "pickaxe",
    "loadhouse": "crate",
    "barracks": "shield",
    "mercenary_post": "coin_sack",
    "siegeshop": "wrench",
    "gruntshop": "axe",
    "fletcher": "bow",
    "bakery": "bread",
    "carpenter": "furniture",
    "jeweler": "gem",
    "whitesmith": "fine_wares",
    "wall_column": "wall_brick"
};

function resolveIconKey(key) {
    if (!key) return "crate";
    if (GAME_ICONS[key]) return key;
    const mapped = GAME_ICON_ALIASES[key];
    if (mapped && GAME_ICONS[mapped]) return mapped;
    return "crate";
}

function getIconSVG(key, className, extraStyle) {
    const k = resolveIconKey(key);
    const cls = className || "ui-icon";
    const styleAttr = extraStyle ? ` style="${extraStyle}"` : "";
    return `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true"${styleAttr}>${GAME_ICONS[k]}</svg>`;
}

function getIconDataUri(key, px) {
    const k = resolveIconKey(key);
    const size = px || 32;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24">${GAME_ICONS[k]}</svg>`;
    return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
}

function getIconCursorCss(key, hotX, hotY, fallback) {
    const hx = hotX !== undefined ? hotX : 14;
    const hy = hotY !== undefined ? hotY : 14;
    const fb = fallback || "pointer";
    return `url("${getIconDataUri(key, 28)}") ${hx} ${hy}, ${fb}`;
}

function drawIconToCanvas(ctx, key, x, y, w, h, onDone) {
    const img = new Image();
    img.onload = function() {
        ctx.drawImage(img, x, y, w, h);
        if (typeof onDone === "function") onDone();
    };
    img.src = getIconDataUri(key, Math.max(64, Math.round(Math.max(w, h) * 2)));
}

function hydrateStaticIcons(root) {
    const scope = root || (typeof document !== "undefined" ? document : null);
    if (!scope || !scope.querySelectorAll) return;
    const nodes = scope.querySelectorAll("[data-icon]");
    for (let i = 0; i < nodes.length; i++) {
        const el = nodes[i];
        const key = el.getAttribute("data-icon");
        const cls = el.getAttribute("data-icon-class") || "ui-icon";
        el.innerHTML = getIconSVG(key, cls);
    }
}

window.GAME_ICONS = GAME_ICONS;
window.GAME_ICON_ALIASES = GAME_ICON_ALIASES;
window.resolveIconKey = resolveIconKey;
window.getIconSVG = getIconSVG;
window.getIconDataUri = getIconDataUri;
window.getIconCursorCss = getIconCursorCss;
window.drawIconToCanvas = drawIconToCanvas;
window.hydrateStaticIcons = hydrateStaticIcons;

if (typeof document !== "undefined") {
    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", function() { hydrateStaticIcons(document); });
    } else {
        hydrateStaticIcons(document);
    }
}
