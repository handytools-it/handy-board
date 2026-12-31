// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
// The app with its own window. It starts the same server as everywhere else (dist/server.mjs --local) as a second process of its own and shows it.
// The page in the window has no more rights than in a browser: no Node, no bridge, and it cannot leave the board's own address.
import {
  app,
  BrowserWindow,
  Menu,
  nativeTheme,
  powerSaveBlocker,
  screen,
  session,
  shell,
  utilityProcess,
} from 'electron';
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { drawEmoji } from './emoji.mjs';
import { mayClose, placeOn, turnLog } from './place.mjs';

const here = import.meta.dirname;
const server = [path.join(process.resourcesPath, 'server'), path.join(here, 'stage')].find((p) =>
  existsSync(path.join(p, 'server.mjs')),
);
// Boards live where the version without a window keeps them too, so both show the same boards. What the window itself remembers goes one folder deeper
const home = os.homedir();
const [dir, name] =
  process.platform === 'win32'
    ? [process.env.APPDATA || path.join(home, 'AppData/Roaming'), 'Handy Board']
    : process.platform === 'darwin'
      ? [path.join(home, 'Library/Application Support'), 'Handy Board']
      : [process.env.XDG_DATA_HOME || path.join(home, '.local/share'), 'handy-board'];
// The same place as in src/server/env.ts
const DATA = process.env.DATA_DIR || path.join(dir, name);
const WIN = path.join(DATA, 'window');
// only for this account of the computer, from the first moment: the server sets the same on the folder a little later
mkdirSync(WIN, { recursive: true, mode: 0o700 });
app.setPath('userData', WIN);
app.setPath('sessionData', WIN);
const logFile = path.join(DATA, 'app.log');
const log = (s) => {
  try {
    turnLog(logFile, { existsSync, statSync, renameSync });
    appendFileSync(logFile, `${new Date().toISOString()} ${String(s).replace(/#\S+/g, '#…').trimEnd()}\n`);
  } catch {
    /* a full disk must not stop the app */
  }
};
// The menu speaks the language of the page: the system's at the start, then whatever the person chose in the settings. Words of the menu only; everything else is translated in the page itself
let tongue = (app.getPreferredSystemLanguages?.()[0] ?? app.getLocale() ?? 'en').toLowerCase();
const WORDS = {
  de: {
    File: 'Datei',
    'All boards': 'Alle Boards',
    'Save a copy of all boards…': 'Kopie aller Boards speichern…',
    'Show the folder with boards': 'Ordner mit den Boards zeigen',
    Quit: 'Beenden',
    Edit: 'Bearbeiten',
    Cut: 'Ausschneiden',
    Copy: 'Kopieren',
    Paste: 'Einfügen',
    'Select all': 'Alles auswählen',
    Window: 'Fenster',
    'Full screen': 'Vollbild',
    Minimise: 'Minimieren',
    Help: 'Hilfe',
    'Handy Board help': 'Hilfe zu Handy Board',
    'About Handy Board': 'Über Handy Board',
    Hide: 'Ausblenden',
    'Hide others': 'Andere ausblenden',
    'The boards could not be opened': 'Die Boards konnten nicht geöffnet werden',
    'Close the app and start it again. Your boards are safe on the disk. The details are in this file:':
      'Schließe die App und starte sie neu. Deine Boards liegen sicher auf der Festplatte. Einzelheiten stehen in dieser Datei:',
    'These boards were saved by a newer version of the program. Install the newest version. Your boards are safe on the disk. The details are in this file:':
      'Diese Boards wurden von einer neueren Version des Programms gespeichert. Installiere die neueste Version. Deine Boards sind sicher auf der Festplatte. Die Details stehen in dieser Datei:',
  },
  es: {
    File: 'Archivo',
    'All boards': 'Todas las pizarras',
    'Save a copy of all boards…': 'Guardar una copia de todas las pizarras…',
    'Show the folder with boards': 'Mostrar la carpeta de las pizarras',
    Quit: 'Salir',
    Edit: 'Edición',
    Cut: 'Cortar',
    Copy: 'Copiar',
    Paste: 'Pegar',
    'Select all': 'Seleccionar todo',
    Window: 'Ventana',
    'Full screen': 'Pantalla completa',
    Minimise: 'Minimizar',
    Help: 'Ayuda',
    'Handy Board help': 'Ayuda de Handy Board',
    'About Handy Board': 'Acerca de Handy Board',
    Hide: 'Ocultar',
    'Hide others': 'Ocultar otros',
    'The boards could not be opened': 'No se pudieron abrir las pizarras',
    'Close the app and start it again. Your boards are safe on the disk. The details are in this file:':
      'Cierra la aplicación y ábrela de nuevo. Tus pizarras están a salvo en el disco. Los detalles están en este archivo:',
    'These boards were saved by a newer version of the program. Install the newest version. Your boards are safe on the disk. The details are in this file:':
      'Estos tableros se guardaron con una versión más nueva del programa. Instala la versión más reciente. Tus tableros están seguros en el disco. Los detalles están en este archivo:',
  },
  fr: {
    File: 'Fichier',
    'All boards': 'Tous les tableaux',
    'Save a copy of all boards…': 'Enregistrer une copie de tous les tableaux…',
    'Show the folder with boards': 'Afficher le dossier des tableaux',
    Quit: 'Quitter',
    Edit: 'Édition',
    Cut: 'Couper',
    Copy: 'Copier',
    Paste: 'Coller',
    'Select all': 'Tout sélectionner',
    Window: 'Fenêtre',
    'Full screen': 'Plein écran',
    Minimise: 'Réduire',
    Help: 'Aide',
    'Handy Board help': 'Aide de Handy Board',
    'About Handy Board': 'À propos de Handy Board',
    Hide: 'Masquer',
    'Hide others': 'Masquer les autres',
    'The boards could not be opened': 'Impossible d’ouvrir les tableaux',
    'Close the app and start it again. Your boards are safe on the disk. The details are in this file:':
      'Fermez l’application et relancez-la. Vos tableaux sont en sécurité sur le disque. Les détails sont dans ce fichier :',
    'These boards were saved by a newer version of the program. Install the newest version. Your boards are safe on the disk. The details are in this file:':
      'Ces tableaux ont été enregistrés par une version plus récente du programme. Installez la dernière version. Vos tableaux sont en sécurité sur le disque. Les détails sont dans ce fichier :',
  },
  pt: {
    File: 'Arquivo',
    'All boards': 'Todos os quadros',
    'Save a copy of all boards…': 'Salvar uma cópia de todos os quadros…',
    'Show the folder with boards': 'Mostrar a pasta dos quadros',
    Quit: 'Sair',
    Edit: 'Editar',
    Cut: 'Recortar',
    Copy: 'Copiar',
    Paste: 'Colar',
    'Select all': 'Selecionar tudo',
    Window: 'Janela',
    'Full screen': 'Tela cheia',
    Minimise: 'Minimizar',
    Help: 'Ajuda',
    'Handy Board help': 'Ajuda do Handy Board',
    'About Handy Board': 'Sobre o Handy Board',
    Hide: 'Ocultar',
    'Hide others': 'Ocultar outros',
    'The boards could not be opened': 'Não foi possível abrir os quadros',
    'Close the app and start it again. Your boards are safe on the disk. The details are in this file:':
      'Feche o aplicativo e abra de novo. Seus quadros estão seguros no disco. Os detalhes estão neste arquivo:',
    'These boards were saved by a newer version of the program. Install the newest version. Your boards are safe on the disk. The details are in this file:':
      'Estes quadros foram salvos por uma versão mais nova do programa. Instale a versão mais recente. Seus quadros estão seguros no disco. Os detalhes estão neste arquivo:',
  },
};
const L = (a, b) => (tongue.startsWith('pl') ? a : (WORDS[tongue.slice(0, 2)]?.[b] ?? b));

/** The server ends with this code when the boards were saved by a newer version, see src/server/db.ts. */
const NEWER = 78;
let win = null,
  child = null,
  origin = '',
  leaving = false,
  tries = 0;
/** While guests can come in, the computer must not fall asleep on its own: the server asks for it and takes it back. The screen may still go dark, and a closed lid still wins. */
let hold = null;
const awake = (on) => {
  if (on && hold === null) hold = powerSaveBlocker.start('prevent-app-suspension');
  else if (!on && hold !== null) {
    powerSaveBlocker.stop(hold);
    hold = null;
  }
};
/** Runs a small piece of the page's own code. Only on our own page, never on anything else that got into the window. */
const page = (js) =>
  win && mine(win.webContents.getURL())
    ? win.webContents.executeJavaScript(js, true).catch(() => undefined)
    : Promise.resolve(undefined);
/** After each load: the menu in the language of the page, and the frame of the window dark or light like the page. */
async function match() {
  const r = await page(
    "({ l: document.documentElement.lang, d: (() => { try { const k = JSON.parse(localStorage.getItem('kb-look') || 'null'); return k ? k.id : 'classic'; } catch { return 'classic'; } })() })",
  );
  if (!r) return;
  if (r.l && r.l.toLowerCase() !== tongue) {
    tongue = String(r.l).toLowerCase();
    menu();
  }
  nativeTheme.themeSource = r.d === 'dark' ? 'dark' : r.d === 'classic' ? 'light' : 'system';
}

/** Starts the server and gives the address the owner comes in with. */
function serve() {
  return new Promise((yes, no) => {
    // A program opened from the desktop does not get the folders of the terminal, and tunnel programs are often there
    const PATH = [
      process.env.PATH,
      ...(process.platform === 'win32' ? [] : ['/opt/homebrew/bin', '/usr/local/bin', path.join(home, '.local/bin')]),
    ]
      .filter(Boolean)
      .join(path.delimiter);
    const lang = (app.getPreferredSystemLanguages()[0] ?? 'en').replace('-', '_');
    // Always the same port, when it is free: links sent to guests on the same network still work after a restart, and the window finds its own settings again
    let out = '';
    const p = (child = utilityProcess.fork(path.join(server, 'server.mjs'), ['--local', '--no-open'], {
      cwd: DATA,
      stdio: 'pipe',
      serviceName: 'Handy Board server',
      env: {
        ...process.env,
        PATH,
        LANG: `${lang}.UTF-8`,
        DATA_DIR: DATA,
        PORT: process.env.PORT || '34730',
        NODE_NO_WARNINGS: '1',
      },
    }));
    const slow = setTimeout(() => {
      // a server that hangs at the start does not stay behind while the window says "trouble" or starts another one
      out = null;
      if (child === p) child = null;
      p.kill();
      no(new Error('the server did not start in 40 seconds'));
    }, 40e3);
    const lock = () => {
      const l = JSON.parse(readFileSync(path.join(DATA, 'local.json'), 'utf8'));
      return `http://127.0.0.1:${+l.port}/local#${l.token}`;
    };
    const ready = (u) => {
      clearTimeout(slow);
      origin = new URL(u).origin;
      yes(u);
    };
    const read = (d) => {
      log(d);
      if (out === null) return;
      out += d;
      const m = /http:\/\/127\.0\.0\.1:\d+\/local#[\w-]+/.exec(out);
      if (m) {
        out = null;
        ready(m[0]);
      }
    };
    p.on('message', (m) => {
      if (m === 'look' && win) {
        if (win.isMinimized()) win.restore();
        win.show();
        app.focus({ steal: true });
      } else if (m === 'awake') awake(true);
      else if (m === 'rest') awake(false);
      else if (m === 'folder') shell.openPath(DATA);
      else if (m?.emoji)
        drawEmoji(m.emoji.list)
          .catch((e) => {
            log(`emoji: ${e?.message}`);
            return {};
          })
          .then((pics) => child === p && p.postMessage({ emoji: { id: m.emoji.id, pics } }));
    }); // 'look': a program asks for access and the question is in our window
    p.stdout.on('data', read);
    p.stderr.on('data', (d) => log(d));
    p.on('exit', (code) => {
      if (child === p) child = null;
      awake(false);
      if (leaving) return;
      if (out !== null) {
        clearTimeout(slow);
        if (code === 0)
          try {
            return ready(lock());
          } catch {
            /* it was not running after all */
          }
        if (code === NEWER)
          return no(Object.assign(new Error('the boards were saved by a newer version'), { newer: true }));
        return no(new Error(`the server stopped at the start (${code})`));
      } // code 0: the version without a window already runs and has these boards open
      log(`server stopped (${code})`);
      if (++tries > 3) return trouble(`the server stopped (${code})`);
      setTimeout(() => open(), 500);
    });
  });
}
async function open() {
  try {
    await win?.loadURL(await serve());
    setTimeout(() => {
      tries = 0;
    }, 60e3).unref();
  } catch (e) {
    trouble(e.message, e.newer);
  }
}
/** `newer`: the folder with boards was last used by a newer version of the program (src/server/db.ts). Starting again would not help, so the window says what will. */
function trouble(why, newer = false) {
  log('trouble: ' + why);
  if (!win || leaving) return;
  const t = L('Nie udało się otworzyć tablic', 'The boards could not be opened'),
    p = newer
      ? L(
          'Te tablice zapisała nowsza wersja programu. Zainstaluj najnowszą wersję. Tablice są bezpieczne na dysku. Szczegóły są w pliku:',
          'These boards were saved by a newer version of the program. Install the newest version. Your boards are safe on the disk. The details are in this file:',
        )
      : L(
          'Zamknij aplikację i uruchom ją jeszcze raz. Tablice są bezpieczne na dysku. Szczegóły są w pliku:',
          'Close the app and start it again. Your boards are safe on the disk. The details are in this file:',
        );
  win.loadURL(
    'data:text/html;charset=utf-8,' +
      encodeURIComponent(
        `<body style="margin:0;height:100vh;display:grid;place-items:center;background:#17463A;font:17px system-ui"><main style="background:#fff;padding:28px 32px;max-width:440px"><h1 style="font-size:24px;margin:0 0 12px">${t}</h1><p>${p}</p><p style="font-size:13px;word-break:break-all">${logFile.replace(/[<&]/g, '')}</p></main></body>`,
      ),
  );
}

const mine = (u) => {
  try {
    return !!origin && new URL(u).origin === origin;
  } catch {
    return false;
  }
};
/** Web pages open in the person's own browser. Other kinds of addresses are not passed on, because they could start programs. */
const outside = (u) => {
  try {
    if (['http:', 'https:', 'mailto:'].includes(new URL(u).protocol)) shell.openExternal(u);
  } catch {
    /* not an address */
  }
};
const safe = { contextIsolation: true, sandbox: true, nodeIntegration: false, webviewTag: false, spellcheck: true };
app.on('web-contents-created', (_e, w) => {
  w.setWindowOpenHandler(({ url }) => {
    if (mine(url))
      return {
        action: 'allow',
        overrideBrowserWindowOptions: { width: 900, height: 780, autoHideMenuBar: true, webPreferences: safe },
      };
    outside(url);
    return { action: 'deny' };
  });
  w.on('will-navigate', (e) => {
    if (!e.isMainFrame) return;
    if (!mine(e.url)) {
      e.preventDefault();
      outside(e.url);
    }
  });
  w.on('context-menu', (_ev, p) => {
    if (!p.isEditable && !p.selectionText) return;
    const f = p.editFlags;
    Menu.buildFromTemplate([
      ...p.dictionarySuggestions.slice(0, 5).map((s) => ({ label: s, click: () => w.replaceMisspelling(s) })),
      ...(p.dictionarySuggestions.length ? [{ type: 'separator' }] : []),
      { role: 'cut', label: L('Wytnij', 'Cut'), enabled: f.canCut },
      { role: 'copy', label: L('Kopiuj', 'Copy'), enabled: f.canCopy },
      { role: 'paste', label: L('Wklej', 'Paste'), enabled: f.canPaste },
    ]).popup();
  });
});

const boundsFile = path.join(WIN, 'place.json');
function show() {
  let b = {};
  try {
    b = placeOn(
      JSON.parse(readFileSync(boundsFile, 'utf8')),
      screen.getAllDisplays().map((d) => d.workArea),
    );
  } catch {
    /* first start */
  }
  win = new BrowserWindow({
    width: 1360,
    height: 880,
    ...b,
    minWidth: 420,
    minHeight: 480,
    show: false,
    backgroundColor: '#17463A',
    title: app.name,
    autoHideMenuBar: true,
    icon: process.platform === 'linux' ? path.join(here, 'build/icon.png') : undefined,
    webPreferences: safe,
  });
  if (b.max) win.maximize();
  win.once('ready-to-show', () => win.show());
  win.webContents.on('did-finish-load', match);
  // the look or the language was changed in the settings, without a new load: the frame and the menu follow at once
  win.webContents.on('did-change-theme-color', match);
  win.webContents.on('did-navigate-in-page', match);
  win.on('close', (e) => {
    try {
      writeFileSync(boundsFile, JSON.stringify({ ...win.getNormalBounds(), max: win.isMaximized() }));
    } catch {
      /* not important */
    }
    if (!leaving) {
      e.preventDefault();
      leave();
    }
  });
  open();
}
/** Closing the window ends the program, because guests are on this computer. If somebody is on a board, the owner is asked first, in the page itself. */
let asking = false;
async function leave() {
  if (leaving || asking) return;
  asking = true;
  let go = true;
  try {
    if (mine(win?.webContents.getURL()))
      go = await mayClose({
        ask: () => win.webContents.executeJavaScript('window.handyLeave ? window.handyLeave() : true', true),
        probe: () => win.webContents.executeJavaScript('true', true),
        // the computer is kept awake exactly while guests can come in
        shared: () => hold !== null,
        gone: new Promise((r) => win.webContents.once('render-process-gone', r)),
      });
  } catch {
    /* the page does not answer: close */
  }
  asking = false;
  if (go === false) return;
  leaving = true;
  const p = child;
  if (p)
    await new Promise((done) => {
      const t = setTimeout(() => {
        p.kill();
        done();
      }, 5000);
      p.once('exit', () => {
        clearTimeout(t);
        done();
      });
      p.postMessage('stop');
    });
  app.exit(0);
}

function menu() {
  const mac = process.platform === 'darwin';
  const about = {
    label: L('Handy Board: informacje', 'About Handy Board'),
    click: () => page("window.open('/about','_blank')"),
  };
  const file = {
    label: L('Plik', 'File'),
    submenu: [
      {
        label: L('Wszystkie tablice', 'All boards'),
        click: () => page("location.pathname === '/' || location.assign('/')"),
      },
      { type: 'separator' },
      {
        label: L('Zapisz kopię wszystkich tablic…', 'Save a copy of all boards…'),
        click: () => origin && win?.webContents.downloadURL(origin + '/api/local/backup'),
      },
      { label: L('Pokaż folder z tablicami', 'Show the folder with boards'), click: () => shell.openPath(DATA) },
      ...(mac ? [] : [{ type: 'separator' }, { label: L('Zakończ', 'Quit'), click: leave }]),
    ],
  };
  const edit = {
    label: L('Edycja', 'Edit'),
    submenu: [
      { label: L('Wytnij', 'Cut'), role: 'cut' },
      { label: L('Kopiuj', 'Copy'), role: 'copy' },
      { label: L('Wklej', 'Paste'), role: 'paste' },
      { label: L('Zaznacz wszystko', 'Select all'), role: 'selectAll' },
    ],
  };
  // Undo is left to the board: Cmd+Z in the menu would never reach it. Page zoom is left out for the same reason
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      ...(mac
        ? [
            {
              label: app.name,
              submenu: [
                about,
                { type: 'separator' },
                { label: L('Ukryj', 'Hide'), role: 'hide' },
                { label: L('Ukryj pozostałe', 'Hide others'), role: 'hideOthers' },
                { type: 'separator' },
                { label: L('Zakończ', 'Quit'), accelerator: 'Cmd+Q', click: leave },
              ],
            },
          ]
        : []),
      file,
      edit,
      {
        label: L('Okno', 'Window'),
        submenu: [
          { label: L('Pełny ekran', 'Full screen'), role: 'togglefullscreen' },
          { label: L('Minimalizuj', 'Minimise'), role: 'minimize' },
        ],
      },
      {
        label: L('Pomoc', 'Help'),
        submenu: [
          {
            label: L('Pomoc Handy Board', 'Handy Board help'),
            click: () => page("window.dispatchEvent(new Event('hb-help'))"),
          },
          ...(mac ? [] : [about]),
        ],
      },
    ]),
  );
}

if (!app.requestSingleInstanceLock()) app.exit(0);
else {
  if (process.platform === 'win32') app.setAppUserModelId('it.handytools.board'); // one button on the taskbar, with the right name
  app.on('second-instance', () => {
    if (win) {
      if (win.isMinimized()) win.restore();
      win.show();
      win.focus();
    }
  });
  app.on('activate', () => {
    if (win) {
      if (win.isMinimized()) win.restore();
      win.show();
    }
  }); // a second start, or a click on the icon in the Dock, brings the one window back
  app.on('window-all-closed', () => leave());
  app.on('before-quit', (e) => {
    if (!leaving) {
      e.preventDefault();
      leave();
    }
  });
  app.whenReady().then(() => {
    const may = new Set(['clipboard-read', 'clipboard-sanitized-write', 'fullscreen']);
    const from = (w, d) => mine(d?.requestingUrl ?? d?.requestingOrigin ?? w?.getURL());
    session.defaultSession.setPermissionRequestHandler((w, what, cb, d) =>
      cb(what === 'fullscreen' || (may.has(what) && from(w, d))),
    );
    session.defaultSession.setPermissionCheckHandler(
      (w, what, o) => what === 'fullscreen' || (may.has(what) && mine(o)),
    );
    menu();
    show();
  });
}
