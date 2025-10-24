'use strict';

/*
 * GSConnect - Photo UI Integration (uses the Share plugin)
 * ----------------------------------------------
 * Ce module crée le menu "Photos" et ouvre la fenêtre d'affichage
 * des images depuis le dossier DCIM du mobile, avec cache local.
 */

const { Gio, GLib, Gtk, GObject, GdkPixbuf } = imports.gi;

import PhotoWindow from './photoWindow.js';

var PhotoCache = GObject.registerClass(
class PhotoCache extends GObject.Object {

    _init(device) {
        super._init();
        this.device = device;

        // Dossier cache : ~/.cache/photos/<device-id>/
        this.cacheDir = GLib.build_filenamev([
            GLib.get_user_cache_dir(),
            'photos',
            device.name
        ]);
        GLib.mkdir_with_parents(this.cacheDir, 0o755);

        // sous-dossier cache
        //  ~/.cache/photos/<device-id>/thumbs -> vignette
        //  ~/.cache/photos/<device-id>/full -> photos

        const fullDir = GLib.build_filenamev([this.cacheDir, 'full']);
        const thumbDir = GLib.build_filenamev([this.cacheDir, 'thumbs']);
        GLib.mkdir_with_parents(fullDir, 0o755);
        GLib.mkdir_with_parents(thumbDir, 0o755);

        this.fullDir = Gio.File.new_for_path(fullDir);
        this.thumbDir = Gio.File.new_for_path(thumbDir);
    }

    async listLocalPictures() {
        // Liste les fichiers locaux
        const cancellable = new Gio.Cancellable(); // Crée un objet Cancellable
        const enumerator = await this.fullDir.enumerate_children_async(
            Gio.FILE_ATTRIBUTE_STANDARD_NAME,
            Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS,
            GLib.PRIORITY_DEFAULT,
            cancellable);

        const infos = await enumerator.next_files_async(10000,
            GLib.PRIORITY_DEFAULT, cancellable);
        enumerator.close_async(GLib.PRIORITY_DEFAULT, null, null);

        // Trie par nom décroissant (les plus récentes en premier)
        infos.sort((a, b) => b.get_name().localeCompare(a.get_name()));

        // Stocke les chemins des photos et des vignettes
        let infos2 = [];
        for (const info of infos) {
            const name = info.get_name();
            const thumbPath = this.thumbDir.get_child(name).get_path();
            const picPath = this.fullDir.get_child(name).get_path();
            if (GLib.file_test(picPath, GLib.FileTest.EXISTS)) {
                infos2.push({ name: name, thumbPath: thumbPath, picPath: picPath });
            }                
        }
        return infos2;
    }

    async purgeMissingFiles(remoteFiles) {
        const infos = await this.listLocalPictures();
        let deleted = 0;
        for (const info of infos) {
            if (! remoteFiles.some(rf => rf.get_name() == info.name)) {
                /* This file is on the mobile anymore, delete it from the cache */
                this.deletePicture(info.name, false, false);
                deleted++;
            }
        }
        if (deleted > 0) {
            debug(deleted + " picture(s) have been deleted on the mobile", this.device.name);
            // Refresh the content if photo the window is open
            this.showPhotoWindow(false);
        }
    }
    /**
     * Ouvre la fenêtre de visualisation des photos.
     */
    showPhotoWindow(openWindow = true) {
        if (!this._window) {
            if (openWindow)
            {
                this._window = new PhotoWindow(this.device, this.cacheDir, this);
                // Quand la fenêtre est fermée, on remet photoUI à null
                this._window.connect('destroy', () => {
                    debug("Photo window closed.", this.device.name);
                    this._window = null;
                });
            }
        }
        else {
            // Refresh the content
            this._window.populate();
            this._window.present();
        }
    }

    async _deleteFile(filePath) {
        const file = Gio.File.new_for_path(filePath);
        file.delete_async(GLib.PRIORITY_DEFAULT, null, (f, res) => {
            try {
                f.delete_finish(res);
            } catch (e) {
                logError(e, `Failed to delete file ${filePath}`);
            }
        });
    }

    async deletePicture(filename, refreshView = false, remote = false) {
        try {
            const filePath = this.fullDir.get_child(filename).get_path();
            const thumbPath = this.thumbDir.get_child(filename).get_path();

            if (remote) {
                // Supprime la photo sur le mobile
                const photoPlugin = this.device.getPlugin('photo2');
                if (photoPlugin) {
                    try { 
                        // We have to use try catch here because of this obscure promise handling
                        await photoPlugin.deleteRemotePhoto(filename);
                    }
                    catch(e) {
                        //
                    }
                }
            }

            // Supprime le fichier original et la vignette
            this._deleteFile(filePath);

            try {
                await this._deleteFile(thumbPath);
            }
            catch(e) {
                // Ignore error on purpose
            }

            debug("Deleted photo " + filename, this.device.name);

            // Raffraichit la vue
            if (refreshView) this.populate();
        } catch (e) {
            logError(e, `Erreur dans deleteLocalPicture pour ${filename}`);
        }
    }

    async _createThumbnail(photoPath, thumbPath) {
        try {
            // Vérifie si la vignette existe déjà
            if (GLib.file_test(thumbPath, GLib.FileTest.EXISTS)) {
                debug(`La vignette "${thumbPath}" existe déjà.`, this.device.name);
                return;
            }

            // Charge l'image avec GdkPixbuf
            const pixbuf = GdkPixbuf.Pixbuf.new_from_file(photoPath);
            if (!pixbuf) {
                throw new Error(`Impossible de charger l'image : ${photoPath}`);
            }

            // Taille maximale de la vignette
            const maxSize = 128;

            // Calcule les dimensions en conservant le ratio
            let width = pixbuf.get_width();
            let height = pixbuf.get_height();
            let scale;

            if (width > height) {
                scale = maxSize / width;
            } else {
                scale = maxSize / height;
            }

            const thumbWidth = Math.round(width * scale);
            const thumbHeight = Math.round(height * scale);

            // Redimensionne l'image
            const thumbPixbuf = pixbuf.scale_simple(
                thumbWidth,
                thumbHeight,
                GdkPixbuf.InterpType.BILINEAR
            );

            // Sauvegarde la vignette
            thumbPixbuf.savev(thumbPath, 'jpeg', ['quality'], ['90']);
        } catch (e) {
            logError(e, `Erreur lors de la création de la vignette pour "${photoPath}" :`);
        }
    }

    _asyncCopy(remoteFile, filename, copycancel) {
        return new Promise((resolve, reject) => {
            
            const thumbPath = GLib.build_filenamev(
                [ this.thumbDir.get_path(), filename ]);

            const destination = GLib.build_filenamev(
                [ this.fullDir.get_path(), filename ]);
                
            remoteFile.copy_async(
                Gio.File.new_for_path(destination),
                Gio.FileCopyFlags.OVERWRITE,
                GLib.PRIORITY_LOW,
                copycancel,
                null,
                (source, result) => {
                    try {
                        source.copy_finish(result);
                        debug(`Photo ${filename} téléchargée vers : ${destination}`, this.device.name);
                        // Crée une vignette
                        this._createThumbnail(destination, thumbPath);
                        resolve();
                    }
                    catch(e) {
                        reject(e);
                    }
                }
            );            
        });
    }

    getCachedPicture(filename) {
        const localPath = GLib.build_filenamev(
                [ this.fullDir.get_path(), filename ]);

        if (GLib.file_test(localPath, GLib.FileTest.EXISTS)) {
            return localPath; 
        }
        else {
            return false;
        }
    }

    async downloadPicture(remoteDir, filename, cancellable) {
        try {
            const remoteFile = remoteDir.get_child(filename);

            // Vérifie si la photo existe déjà dans le cache
            if ( this.getCachedPicture(filename) ) {
                // We should check if the date or the size are differents
                return false; 
            }

            // Télécharge la photo depuis l'appareil si elle n'existe pas
            await this._asyncCopy(remoteFile, filename, cancellable);
            return true;
        } catch (e) {
            logError(e, `Erreur lors du téléchargement de "${photo.name}" :`);
            return false;
        }
    }

});

export default PhotoCache;
