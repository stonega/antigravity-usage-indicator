import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import * as usageView from '../usageView.js';

class Actor {
    constructor(properties = {}) {
        Object.assign(this, {children: [], signals: new Map(), clutter_text: {}}, properties);
    }

    add_child(child) { this.children.push(child); }
    set_child(child) { this.children = [child]; }
    set_width(width) { this.width = width; }
    set_position(x, y) { this.x = x; this.y = y; }
    setSensitive(sensitive) { this.sensitive = sensitive; }
    add_style_class_name(name) { this.style_class = `${this.style_class ?? ''} ${name}`.trim(); }
    connect(signal, callback) { this.signals.set(signal, callback); return signal; }
    disconnect(id) { this.signals.delete(id); }
    emit(signal, ...args) { this.signals.get(signal)?.(this, ...args); }
}

class BoxLayout extends Actor {}
BoxLayout.prototype.orientation = 0;

class Bin extends Actor {}
class FixedLayout {}

class Menu extends Actor {
    constructor() { super(); this.box = this; }
    addMenuItem(item) { this.add_child(item); }
    removeAll() { this.children = []; }
    addAction(text, callback) {
        const item = new MenuItem(text);
        item.connect('activate', callback);
        this.addMenuItem(item);
        return item;
    }
}

class MenuItem extends Actor {
    constructor(text, properties) {
        super(properties);
        this.label = new Actor({text});
        this.add_child(this.label);
    }

    setOrnament(ornament) { this.ornament = ornament; }
}

class SubMenuItem extends MenuItem {
    constructor(text) {
        super(text);
        this.menu = new Menu();
    }
}

class PanelButton extends Actor {
    constructor(...args) {
        super();
        this._init(...args);
    }

    _init(menuAlignment) { this._menuAlignment = menuAlignment; this.menu = new Menu(); }
    destroy() { this.destroyed = true; }
}

class Settings {
    constructor() {
        this.values = new Map([
            ['panel-bucket-id', ''], ['panel-window', '5h'], ['display-mode', 'left'],
            ['server-pid', 0], ['update-interval-seconds', 300],
        ]);
        this.listeners = new Map();
        this.nextId = 0;
    }

    get_string(key) { return this.values.get(key); }
    get_int(key) { return this.values.get(key); }
    set_int(key, value) { this.set_string(key, value); }
    set_string(key, value) {
        if (this.values.get(key) === value)
            return;
        this.values.set(key, value);
        for (const callback of this.listeners.values())
            callback(this, key);
    }
    connect(_signal, callback) { this.listeners.set(++this.nextId, callback); return this.nextId; }
    disconnect(id) { this.listeners.delete(id); }
}

const snapshot = {
    source: 'summary', sourcePid: 123, plan: 'Example plan', fetchedAt: '2026-11-24T00:00:00Z',
    buckets: [
        {id: 'alpha-weekly', group: 'Alpha', name: 'Weekly limit', window: 'weekly', remaining: 0.125, resetAt: '2099-01-01T00:00:00Z'},
        {id: 'alpha-5h', group: 'Alpha', name: 'Five hour limit', window: '5h', remaining: 0.875, resetAt: null},
        {id: 'beta-weekly', group: 'Beta', name: 'Weekly limit', window: 'weekly', remaining: 0.625, resetAt: null},
        {id: 'beta-5h', group: 'Beta', name: 'Five hour limit', window: '5h', remaining: 0.875, resetAt: null},
        {id: 'gamma-weekly', group: 'Gamma', name: 'Weekly limit', window: 'weekly', remaining: 0, resetAt: null},
    ],
};

class Client {
    async fetch() {
        if (this.error)
            throw new Error(this.error);
        return this.snapshot ?? snapshot;
    }
    cancel() { this.cancelled = true; }
}

const settings = new Settings();
let openedPreferences = false;
let indicator;
const timers = new Set();
const context = {
    ...usageView,
    Clutter: {
        ActorAlign: {FILL: 0, CENTER: 1, START: 2, END: 3},
        Orientation: {HORIZONTAL: 0, VERTICAL: 1},
        FixedLayout,
    },
    Gio: {File: {new_for_path: path => path}, FileIcon: Actor},
    GLib: {
        build_filenamev: parts => parts.join('/'),
        timeout_add_seconds: () => { const id = timers.size + 1; timers.add(id); return id; },
        source_remove: id => timers.delete(id),
    },
    GObject: {registerClass: definition => definition},
    Pango: {EllipsizeMode: {NONE: 0}},
    St: {Label: Actor, BoxLayout, Bin, Widget: Actor, Icon: Actor},
    Extension: class {
        constructor() { this.path = '/example'; this.uuid = 'example'; }
        getSettings() { return settings; }
        openPreferences() { openedPreferences = true; }
    },
    Main: {panel: {addToStatusArea: (_uuid, actor) => { indicator = actor; }}},
    PanelMenu: {Button: PanelButton},
    PopupMenu: {
        PopupMenuItem: MenuItem, PopupBaseMenuItem: Actor, PopupMenuSection: Menu,
        PopupSubMenuMenuItem: SubMenuItem, PopupSeparatorMenuItem: Actor,
        Ornament: {DOT: 'dot', NONE: 'none'},
    },
    QuotaClient: Client,
};
const source = readFileSync(new URL('../extension.js', import.meta.url), 'utf8')
    .replace(/^import .*;\n/gm, '')
    .replace(/^import \{[\s\S]*?\} from .*;\n/gm, '')
    .replace('export default class ', 'class ');
const ExtensionClass = vm.runInNewContext(`${source}\nAntigravityUsageExtension;`, context);
const extension = new ExtensionClass();
extension.enable();

assert.equal(indicator._menuAlignment, 0.5);
assert.equal(indicator._label.text, '…');
assert.match(indicator.accessible_name, /Antigravity quota unavailable/);
const panel = indicator.children[0];
assert.equal(panel.style_class, 'panel-status-menu-box');
assert.equal(panel.children[0].gicon.file, '/example/icons/antigravity-symbolic.svg');
assert.equal(panel.children[1], indicator._label);
assert.equal(indicator.menu.box.style_class, undefined);

const headerItem = indicator.menu.children[0];
assert.equal(headerItem.style_class, 'ag-info-item');
assert.equal(headerItem.can_focus, false);
const branding = headerItem.children[0];
assert.equal(branding.style_class, 'ag-header');
assert.equal(branding.children[0].gicon, panel.children[0].gicon);
assert.equal(branding.children[1].orientation, context.Clutter.Orientation.VERTICAL);
assert.deepEqual(branding.children[1].children, [indicator._status, indicator._source, indicator._errorLabel]);
assert.equal(indicator._refreshItem.sensitive, false);

await new Promise(resolve => setImmediate(resolve));

function texts(actor) {
    return [actor.text ?? '', ...(actor.children ?? []).flatMap(texts)].filter(Boolean);
}

function choose(label) {
    const choice = indicator._selector.menu.children.find(item => item.label?.text === label);
    assert.ok(choice, `Missing choice: ${label}`);
    choice.emit('activate');
}

// Panel trigger only shows percentage + mode
assert.equal(indicator._label.text, '88% left');
assert.match(indicator.accessible_name, /Alpha · 5h 88% left/);
assert.equal(indicator._selector.label.text, 'Panel quota: Auto (5h)');
assert.equal(indicator._selector.menu.children[0].ornament, 'dot');

const rows = () => indicator._usageSection.children.filter(item => item.children[0]?.style_class === 'ag-quota');
assert.equal(rows().length, 5);
assert.equal(rows()[0].style_class, 'ag-info-item');
assert.equal(rows()[0].can_focus, false);
for (const heading of ['Alpha · Weekly', 'Alpha · 5h', 'Beta · Weekly', 'Beta · 5h', 'Gamma · Weekly'])
    assert.ok(texts(indicator._usageSection).includes(heading), `Missing popup heading: ${heading}`);
for (const percent of ['13% left', '88% left', '63% left', '0% left'])
    assert.ok(texts(indicator._usageSection).includes(percent), `Missing popup value: ${percent}`);
assert.ok(texts(indicator._usageSection).includes('Reset time unavailable'));
assert.ok(texts(indicator._usageSection).some(text => text.startsWith('Resets in ')));

assert.equal(indicator._status.text, 'Example plan');
assert.equal(indicator._source.text, 'PID 123');
assert.equal(indicator._source.visible, true);
assert.equal(indicator._errorLabel.visible, false);
assert.equal(indicator._updated.visible, true);
assert.equal(indicator._updated.text, usageView.updatedLabel(snapshot.fetchedAt));
assert.match(indicator._updated.accessible_name, /^Last updated /);
assert.equal(indicator._refreshItem.children.at(-1), indicator._updated);
assert.equal(indicator._updated.x_align, context.Clutter.ActorAlign.END);
assert.equal(indicator.menu.children.at(-2), indicator._refreshItem);
assert.equal(indicator.menu.children.at(-1).label.text, 'Settings');

// Progress bars use FixedLayout with fixed width and color tiers
const track = rows()[0].children[0].children[2];
assert.equal(track.width, 320);
assert.equal(track.children.length, 1);
assert.equal(track.children[0].width, Math.round(320 * 0.125));
assert.match(track.children[0].style, /#f6d32d/);

const emptyTrack = rows()[4].children[0].children[2];
assert.equal(emptyTrack.children.length, 0);

// Selecting a specific bucket updates only the percentage in the panel trigger
choose('Beta · Weekly');
assert.equal(settings.get_string('panel-bucket-id'), 'beta-weekly');
assert.equal(indicator._label.text, '63% left');
assert.equal(indicator._selector.label.text, 'Panel quota: Beta · Weekly');
assert.equal(rows().length, 5);

extension.disable();
assert.equal(timers.size, 0);
assert.equal(settings.listeners.size, 0);
extension.enable();
await new Promise(resolve => setImmediate(resolve));
assert.equal(indicator._label.text, '63% left');

// Used display mode
settings.set_string('display-mode', 'used');
assert.equal(indicator._label.text, '38% used');
const usedTrack = rows()[0].children[0].children[2];
assert.equal(usedTrack.children[0].width, Math.round(320 * 0.875));
assert.match(usedTrack.children[0].style, /#f6d32d/);
const exhaustedTrack = rows()[4].children[0].children[2];
assert.equal(exhaustedTrack.children[0].width, 320);
assert.match(exhaustedTrack.children[0].style, /#ed333b/);

// Missing pinned bucket falls back cleanly in panel and shows notice in selector menu
settings.set_string('panel-bucket-id', 'removed');
assert.equal(indicator._label.text, '13% used');
assert.ok(texts(indicator._selector.menu).includes('Selected quota unavailable — choose another'));

choose('Auto · all windows');
assert.equal(settings.get_string('panel-bucket-id'), '');
assert.equal(settings.get_string('panel-window'), 'all');
assert.equal(indicator._label.text, '100% used');
assert.equal(indicator._selector.label.text, 'Panel quota: Auto (all)');

choose('Auto · 5h');
assert.equal(settings.get_string('panel-window'), '5h');
assert.equal(indicator._selector.menu.children[0].ornament, 'dot');

// Stale state keeps panel trigger clean (only percentage) and shows error in popup
indicator._client.error = 'Example source unavailable';
await indicator.refresh();
assert.equal(indicator._label.text, '13% used');
assert.equal(indicator._source.text, 'PID 123 · stale');
assert.equal(indicator._errorLabel.visible, true);
assert.equal(indicator._errorLabel.text, 'Example source unavailable');
assert.equal(indicator._updated.text, usageView.updatedLabel(snapshot.fetchedAt));
assert.equal(rows().length, 5);

indicator._client.error = null;
indicator._refreshItem.emit('activate');
await new Promise(resolve => setImmediate(resolve));
assert.equal(indicator._errorLabel.visible, false);
assert.equal(indicator._source.text, 'PID 123');

// CLI snapshot strips 'CLI quota · ' prefix and keeps panel trigger concise
settings.set_string('display-mode', 'left');
indicator._client.snapshot = {
    source: 'cli', sourcePid: null, plan: null, fetchedAt: '2026-12-04T01:46:00Z',
    buckets: [
        {id: 'cli:3p-5h', group: 'CLI quota · 3p', name: '3p-5h', window: '5h', remaining: 1, resetAt: null},
        {id: 'cli:gemini-5h', group: 'CLI quota · gemini', name: 'gemini-5h', window: '5h', remaining: 0.9201, resetAt: null},
        {id: 'cli:gemini-weekly', group: 'CLI quota · gemini', name: 'gemini-weekly', window: 'weekly', remaining: 0.8762, resetAt: null},
    ],
};
await indicator.refresh();
assert.equal(indicator._status.text, 'Antigravity');
assert.equal(indicator._source.text, '');
assert.equal(indicator._source.visible, false);
assert.equal(indicator._label.text, '92% left');
assert.ok(!indicator._label.text.includes('CLI quota'));
assert.ok(texts(indicator._usageSection).includes('Claude/GPT · 5h'));
assert.ok(!texts(indicator._usageSection).includes('3p · 5h'));
assert.ok(texts(indicator._usageSection).includes('Gemini · 5h'));
assert.ok(texts(indicator._usageSection).includes('Gemini · Weekly'));
assert.ok(texts(indicator._selector.menu).includes('Claude/GPT · 5h'));
assert.ok(!texts(indicator._selector.menu).includes('3p · 5h'));

indicator._client.error = 'CLI quota is stale.';
await indicator.refresh();
assert.equal(indicator._source.visible, true);
assert.equal(indicator._source.text, 'Stale');
indicator._client.error = null;
await indicator.refresh();
assert.equal(indicator._source.visible, false);
assert.equal(indicator._source.text, '');

choose('Gemini · Weekly');
assert.equal(indicator._label.text, '88% left');
choose('Auto · 5h');

indicator.menu.children.find(item => item.label?.text === 'Settings').emit('activate');
assert.ok(openedPreferences);

extension.disable();
assert.equal(timers.size, 0);
assert.equal(settings.listeners.size, 0);

// Error with no snapshot
extension.enable();
indicator._client.error = 'Example source unavailable';
settings.set_int('server-pid', 42);
await new Promise(resolve => setImmediate(resolve));
assert.equal(indicator._label.text, '--');
assert.equal(indicator._status.text, 'Antigravity');
assert.equal(indicator._errorLabel.visible, true);
assert.equal(indicator._errorLabel.text, 'Example source unavailable');
assert.equal(indicator._selector.visible, false);
assert.equal(indicator._updated.visible, false);
assert.equal(indicator._updated.text, '');
assert.equal(rows().length, 0);
extension.disable();
console.log('Shell renderer model/window selection, details, persistence, stale data and lifecycle tests passed (mock actors)');
