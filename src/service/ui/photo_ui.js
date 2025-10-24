'use strict';

/*
 * GSConnect - Photo UI Integration (uses the Share plugin)
 * ----------------------------------------------
 * Ce module crée le menu "Photos" et ouvre la fenêtre d'affichage
 * des images depuis le dossier DCIM du mobile, avec cache local.
 */

const { Gio, GLib, Gtk, GObject } = imports.gi;

import PhotoWindow from './photoWindow.js';

var PhotoUI = GObject.registerClass(
class PhotoUI extends GObject.Object {

    _init(device, cacheDir) {
        super._init();
        this.device = device;

        // Dossier cache : ~/.cache/photos/<device-id>/
        this.cacheDir = cacheDir;
    }

    /**
     * Ouvre la fenêtre de visualisation des photos.
     */
    showPhotoWindow() {
        if (!this._window) {
            this._window = new PhotoWindow(this.device, this.cacheDir);
            // Quand la fenêtre est fermée, on remet photoUI à null
            this._window.connect('destroy', () => {
                debug("Photo window closed.", this.device.name);
                this._window = null;
            });
        }
        else {
            // Refresh the content
            this._window.populate();
            this._window.present();
        }
    }

});

export default PhotoUI;
