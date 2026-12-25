import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Pango from 'gi://Pango';
import St from 'gi://St';

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

import {QuotaClient} from './quotaClient.js';
import {
    bucketLabel,
    groupBuckets,
    panelLabel,
    percentLabel,
    resetDetails,
    selectPanelBucket,
    sourceLabel,
    updatedLabel,
    windowLabel,
} from './usageView.js';

const PANEL_ICON_SIZE = 16;
const HEADER_ICON_SIZE = 20;
const PROGRESS_BAR_WIDTH = 320;
const PROGRESS_BAR_HEIGHT = 7;
const SECONDARY_LABEL_OPACITY = 180;

// GNOME 48 added orientation; GNOME 51 removed vertical.
const VERTICAL_BOX_LAYOUT_PROPS = 'orientation' in St.BoxLayout.prototype
    ? {orientation: Clutter.Orientation.VERTICAL}
    : {vertical: true};

function getProgressColor(percent, mode) {
    if (mode !== 'used') {
        if (percent <= 0.1)
            return '#ed333b';
        if (percent <= 0.3)
            return '#f6d32d';
        return '#2ec27e';
    }
    if (percent >= 0.9)
        return '#ed333b';
    if (percent >= 0.7)
        return '#f6d32d';
    return '#62a0ea';
}

function createWrappedLabel(text, styleClass = 'dim-label', width = PROGRESS_BAR_WIDTH) {
    const label = new St.Label({
        text,
        style_class: styleClass,
        opacity: styleClass.includes('dim-label') ? SECONDARY_LABEL_OPACITY : 255,
        x_align: Clutter.ActorAlign.START,
        width,
    });
    label.clutter_text.line_wrap = true;
    label.clutter_text.ellipsize = Pango.EllipsizeMode.NONE;
    return label;
}

function createProgressBar(value, mode) {
    const normalized = Math.max(0, Math.min(1, Number(value) || 0));
    const fillWidth = Math.round(PROGRESS_BAR_WIDTH * normalized);
    const radius = Math.floor(PROGRESS_BAR_HEIGHT / 2);

    const track = new St.Widget({
        width: PROGRESS_BAR_WIDTH,
        height: PROGRESS_BAR_HEIGHT,
        x_align: Clutter.ActorAlign.START,
        layout_manager: new Clutter.FixedLayout(),
        style: [
            'background-color: rgba(255, 255, 255, 0.16);',
            `border-radius: ${radius}px;`,
            'margin-top: 6px;',
            'margin-bottom: 5px;',
        ].join(' '),
    });

    if (fillWidth > 0) {
        const fill = new St.Widget({
            width: fillWidth,
            height: PROGRESS_BAR_HEIGHT,
            style: [
                `background-color: ${getProgressColor(normalized, mode)};`,
                `border-radius: ${radius}px;`,
            ].join(' '),
        });
        fill.set_position(0, 0);
        track.add_child(fill);
    }

    return track;
}

const UsageIndicator = GObject.registerClass(
class UsageIndicator extends PanelMenu.Button {
    _init(extension) {
        super._init(0.5, 'Antigravity Usage');
        this._extension = extension;
        this._settings = extension.getSettings();
        this._client = new QuotaClient(GLib.build_filenamev([extension.path, 'helpers', 'antigravity_usage.py']));
        this._snapshot = null;
        this._error = null;
        this._busy = false;
        this._disposed = false;
        this._generation = 0;
        this._timer = 0;

        this._logo = new Gio.FileIcon({file: Gio.File.new_for_path(
            GLib.build_filenamev([extension.path, 'icons', 'antigravity-symbolic.svg']))});

        const panel = new St.BoxLayout({style_class: 'panel-status-menu-box'});
        panel.add_child(new St.Icon({
            gicon: this._logo,
            icon_size: PANEL_ICON_SIZE,
            style_class: 'system-status-icon',
            y_align: Clutter.ActorAlign.CENTER,
        }));
        this._label = new St.Label({
            text: '--',
            y_align: Clutter.ActorAlign.CENTER,
        });
        panel.add_child(this._label);
        this.add_child(panel);

        const header = new PopupMenu.PopupBaseMenuItem({
            reactive: false,
            can_focus: false,
            style_class: 'ag-info-item',
        });
        const branding = new St.BoxLayout({style_class: 'ag-header', x_expand: true});
        branding.add_child(new St.Icon({
            gicon: this._logo,
            icon_size: HEADER_ICON_SIZE,
            y_align: Clutter.ActorAlign.START,
        }));
        const details = new St.BoxLayout({
            ...VERTICAL_BOX_LAYOUT_PROPS,
            x_expand: true,
            style_class: 'ag-header-details',
        });
        this._status = new St.Label({
            text: 'Antigravity',
            style_class: 'ag-heading',
            x_align: Clutter.ActorAlign.START,
        });
        this._source = createWrappedLabel('Loading…', 'dim-label', PROGRESS_BAR_WIDTH - HEADER_ICON_SIZE - 10);
        this._errorLabel = createWrappedLabel('', 'ag-error', PROGRESS_BAR_WIDTH - HEADER_ICON_SIZE - 10);
        this._errorLabel.visible = false;
        details.add_child(this._status);
        details.add_child(this._source);
        details.add_child(this._errorLabel);
        branding.add_child(details);
        header.add_child(branding);
        this.menu.addMenuItem(header);

        this._usageSection = new PopupMenu.PopupMenuSection();
        this.menu.addMenuItem(this._usageSection);

        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());

        this._selector = new PopupMenu.PopupSubMenuMenuItem('Panel quota');
        this.menu.addMenuItem(this._selector);

        this._refreshItem = new PopupMenu.PopupBaseMenuItem();
        this._refreshLabel = new St.Label({
            text: 'Refresh now',
            x_expand: true,
            x_align: Clutter.ActorAlign.START,
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._updated = new St.Label({
            text: '',
            style_class: 'dim-label',
            x_align: Clutter.ActorAlign.END,
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._refreshItem.add_child(this._refreshLabel);
        this._refreshItem.add_child(this._updated);
        this._refreshItem.connect('activate', () => void this.refresh());
        this.menu.addMenuItem(this._refreshItem);

        this.menu.addAction('Settings', () => extension.openPreferences());

        this._settingsChanged = this._settings.connect('changed', (_settings, key) => {
            if (key === 'server-pid') {
                this._generation++;
                this._client.cancel();
                this._busy = false;
                this._snapshot = null;
                this._error = null;
                void this.refresh();
            } else if (key === 'update-interval-seconds') {
                this._schedule();
            } else {
                this._render();
            }
        });
        this._menuOpenStateChanged = this.menu.connect('open-state-changed', (_menu, open) => {
            if (open)
                this._render();
        });
        this._schedule();
        void this.refresh();
    }

    _schedule() {
        if (this._timer)
            GLib.source_remove(this._timer);
        this._timer = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT,
            this._settings.get_int('update-interval-seconds'), () => {
                void this.refresh();
                return GLib.SOURCE_CONTINUE;
            });
    }

    async refresh() {
        if (this._busy || this._disposed)
            return;
        this._busy = true;
        const generation = this._generation;
        this._render();
        try {
            const snapshot = await this._client.fetch(this._settings.get_int('server-pid'));
            if (this._disposed || generation !== this._generation)
                return;
            this._snapshot = snapshot;
            this._error = null;
        } catch (error) {
            if (this._disposed || generation !== this._generation)
                return;
            this._error = error.message;
        } finally {
            if (!this._disposed && generation === this._generation) {
                this._busy = false;
                this._render();
            }
        }
    }

    _render() {
        const snapshot = this._snapshot;
        const mode = this._settings.get_string('display-mode');
        const selectedId = this._settings.get_string('panel-bucket-id');
        const panelWindow = this._settings.get_string('panel-window');
        const stale = Boolean(this._error && snapshot);
        const activeBucket = snapshot ? selectPanelBucket(snapshot.buckets, selectedId, panelWindow) : null;

        this._label.text = snapshot
            ? panelLabel(snapshot.buckets, selectedId, panelWindow, mode)
            : this._busy ? '…' : '--';
        this.accessible_name = activeBucket
            ? `Antigravity quota: ${bucketLabel(activeBucket)} ${this._label.text}${stale ? ' (stale)' : ''}`
            : 'Antigravity quota unavailable';

        this._status.text = snapshot?.plan || 'Antigravity';
        const source = snapshot ? sourceLabel(snapshot) : '';
        const sourceText = snapshot
            ? (stale ? (source ? `${source} · stale` : 'Stale') : source)
            : (this._busy ? 'Reading local Antigravity quota…' : '');
        this._source.visible = Boolean(sourceText);
        this._source.text = sourceText;
        this._errorLabel.visible = Boolean(this._error);
        this._errorLabel.text = this._error || '';

        this._refreshItem.setSensitive(!this._busy);
        this._refreshLabel.text = this._busy ? 'Refreshing…' : 'Refresh now';
        this._updated.visible = Boolean(snapshot) || this._busy;
        this._updated.text = this._busy
            ? 'Refreshing…'
            : snapshot ? updatedLabel(snapshot.fetchedAt) : '';
        this._updated.accessible_name = snapshot
            ? `Last updated ${new Date(snapshot.fetchedAt).toLocaleString()}`
            : '';

        this._usageSection.removeAll();
        this._selector.menu.removeAll();
        this._selector.visible = Boolean(snapshot);
        if (!snapshot)
            return;

        const pinnedBucket = selectedId
            ? snapshot.buckets.find(bucket => bucket.id === selectedId)
            : null;
        this._selector.label.text = pinnedBucket
            ? `Panel quota: ${bucketLabel(pinnedBucket)}`
            : `Panel quota: Auto (${panelWindow === 'all' ? 'all' : '5h'})`;

        for (const [window, label] of [['5h', 'Auto · 5h'], ['all', 'Auto · all windows']]) {
            const automatic = new PopupMenu.PopupMenuItem(label);
            automatic.setOrnament(!selectedId && panelWindow === window
                ? PopupMenu.Ornament.DOT
                : PopupMenu.Ornament.NONE);
            automatic.connect('activate', () => {
                this._settings.set_string('panel-window', window);
                this._settings.set_string('panel-bucket-id', '');
            });
            this._selector.menu.addMenuItem(automatic);
        }
        if (selectedId && !pinnedBucket) {
            this._selector.menu.addMenuItem(new PopupMenu.PopupMenuItem(
                'Selected quota unavailable — choose another',
                {reactive: false, can_focus: false},
            ));
        }

        const groups = groupBuckets(snapshot.buckets);
        const showGroupPrefix = groups.length > 1;
        for (const [index, group] of groups.entries()) {
            if (index > 0)
                this._usageSection.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());

            for (const bucket of group.buckets) {
                const row = new PopupMenu.PopupBaseMenuItem({
                    reactive: false,
                    can_focus: false,
                    style_class: 'ag-info-item',
                });
                const content = new St.BoxLayout({
                    ...VERTICAL_BOX_LAYOUT_PROPS,
                    x_expand: true,
                    style_class: 'ag-quota',
                });
                const title = new St.Label({
                    text: showGroupPrefix ? bucketLabel(bucket) : windowLabel(bucket),
                    style_class: 'ag-heading',
                    x_align: Clutter.ActorAlign.START,
                });
                content.add_child(title);

                const percent = new St.Label({
                    text: percentLabel(bucket.remaining, mode),
                    style_class: 'ag-percent',
                    x_align: Clutter.ActorAlign.START,
                });
                content.add_child(percent);

                const value = Math.max(0, Math.min(1, mode === 'used' ? 1 - bucket.remaining : bucket.remaining));
                content.add_child(createProgressBar(value, mode));

                content.add_child(createWrappedLabel(resetDetails(bucket.resetAt), 'dim-label', PROGRESS_BAR_WIDTH));

                row.add_child(content);
                this._usageSection.addMenuItem(row);

                const choice = new PopupMenu.PopupMenuItem(bucketLabel(bucket));
                choice.setOrnament(bucket.id === selectedId
                    ? PopupMenu.Ornament.DOT
                    : PopupMenu.Ornament.NONE);
                choice.connect('activate', () => this._settings.set_string('panel-bucket-id', bucket.id));
                this._selector.menu.addMenuItem(choice);
            }
        }
    }

    destroy() {
        this._disposed = true;
        this._generation++;
        this._client.cancel();
        if (this._timer)
            GLib.source_remove(this._timer);
        this._timer = 0;
        this._settings.disconnect(this._settingsChanged);
        if (this._menuOpenStateChanged) {
            this.menu.disconnect(this._menuOpenStateChanged);
            this._menuOpenStateChanged = 0;
        }
        super.destroy();
    }
});

export default class AntigravityUsageExtension extends Extension {
    enable() {
        this._indicator = new UsageIndicator(this);
        Main.panel.addToStatusArea(this.uuid, this._indicator, 0, 'right');
    }

    disable() {
        this._indicator?.destroy();
        this._indicator = null;
    }
}
