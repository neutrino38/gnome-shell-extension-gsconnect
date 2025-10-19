'use strict';

/*
 * GSConnect - Photo UI Integration (uses the Share plugin)
 * ----------------------------------------------
 * Ce module crée le menu "Photos" et ouvre la fenêtre d'affichage
 * des images depuis le dossier DCIM du mobile, avec cache local.
 */

const { Gio, GLib, Gtk, GObject } = imports.gi;

const PhotoWindow = imports.service.ui.photoWindow.PhotoWindow;

var PhotoUI = GObject.registerClass(
class PhotoUI extends GObject.Object {

    _init(device) {
        super._init();
        this.device = device;
        this.sharePlugin = device.getPlugin('share');

        // Dossier cache : ~/.cache/gsconnect/photos/<device-id>/
        this.cacheDir = GLib.build_filenamev([
            GLib.get_user_cache_dir(),
            'gsconnect',
            'photos',
            device.id
        ]);
        GLib.mkdir_with_parents(this.cacheDir, 0o755);
    }

    /**
     * Ouvre la fenêtre de visualisation des photos.
     */
    showPhotoWindow() {
        if (!this.sharePlugin) {
            log('Share plugin not available for device ' + this.device.name);
            return;
        }

        this._window = new PhotoWindow(this.device, this.sharePlugin, this.cacheDir);

        if (!this.device.connected)
            log(`Device ${this.device.name} offline → using cached photos`);

        this._window.show_all();
    }

});
