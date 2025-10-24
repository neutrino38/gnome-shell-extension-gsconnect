
import Plugin from '../plugin.js';
import PhotoUI from '../ui/photo_ui.js';

'use strict';

const { Gio, GObject, GdkPixbuf, GLib } = imports.gi;

export const Metadata = {
    id: 'org.gnome.Shell.Extensions.GSConnect.Plugin.Photos',
    label: _('Photos'),
    description: _('Browse and view photos from your phone'),
    actions: {
        openPhotos: {
            label: _('Photos'),
            icon_name: 'image-x-generic-symbolic',
            parameter_type: null,
            incoming: [],
            outgoing: [],
        },
    },
    incomingCapabilities: [],
    outgoingCapabilities: [],
    version: 1,
};

const PhotosPlugin = GObject.registerClass({
    GTypeName: 'GSConnectPhotosPlugin',
},
class Photo2Plugin extends Plugin {
    _init(device) {
        super._init(device, 'photo2');

        // Dossier cache : ~/.cache/photos/<device-id>/
        this.cacheDir = GLib.build_filenamev([
            GLib.get_user_cache_dir(),
            'photos',
            device.name
        ]);
        GLib.mkdir_with_parents(this.cacheDir, 0o755);

        // sous-dossier cache
        const fullDir = GLib.build_filenamev([this.cacheDir, 'full']);
        const thumbDir = GLib.build_filenamev([this.cacheDir, 'thumbs']);
        this.fullDir = Gio.File.new_for_path(fullDir);
        this.thumbDir = Gio.File.new_for_path(thumbDir);
        GLib.mkdir_with_parents(fullDir, 0o755);
        GLib.mkdir_with_parents(thumbDir, 0o755);
        this.sftpPlugin = null;
        this.photoUI = null;
        this.scancancel = new Gio.Cancellable(); // Crée un objet Cancellable
        this.downloaded = -1;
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

    _asyncCopy(filename, destination) {
        return new Promise((resolve, reject) => {
            const remoteFile = this.remoteDir.get_child(filename);
            const thumbPath = GLib.build_filenamev(
                [ this.thumbDir.get_path(), filename ]);

            remoteFile.copy_async(
                Gio.File.new_for_path(destination),
                Gio.FileCopyFlags.OVERWRITE,
                GLib.PRIORITY_LOW,
                this.scancancel,
                null,
                (source, result) => {
                    try {
                        source.copy_finish(result);
                        debug(`Photo ${filename} téléchargée vers : ${destination}`, this.device.name);
                        // Crée une vignette
                        this._createThumbnail(destination, thumbPath);
                        this.downloaded++;
                        resolve();
                    }
                    catch(e) {
                        reject(e);
                    }
                }
            );            
        });
    }

    async _downloadPicture(photo) {
        try {
            const localPath = GLib.build_filenamev(
                [ this.fullDir.get_path(), photo.name ]);


            // Vérifie si la photo existe déjà dans le cache
            if (GLib.file_test(localPath, GLib.FileTest.EXISTS)) {
                return false; 
            }

            // Télécharge la photo depuis l'appareil si elle n'existe pas
            await this._asyncCopy(photo.name, localPath)
            return true;
        } catch (e) {
            logError(e, `Erreur lors du téléchargement de "${photo.name}" :`);
            return false;
        }
    }

    getPhotoDir() {
        const root = this.sftpPlugin.gmount.get_root();
        this.remoteDir = root.get_child("sdcard").get_child('DCIM').get_child('Camera').get_child("Photos");
        debug("Filesystem mounted. Photo dir is " + this.remoteDir.get_path() , this.device.name);
    }

    async downloadPhotos() {
        try {
            if (!this.sftpPlugin.gmount) {
                debug("Phone system filesystem is not mounted yet.", this.device.name);
                return;
            }

            if (this.downloaded >= 0) {
                debug("Download is already in progress.", this.device.name);
                return;                
            }
            this.getPhotoDir();

            const IMAGE_EXTENSIONS = [
                '.jpg', '.jpeg', '.jpe',  // JPEG
                '.png',                  // PNG
                '.heic', '.heif',        // HEIC/HEIF (iOS/Android)
                '.gif',                  // GIF
                '.webp',                 // WebP
            ];

    
            // Liste les fichiers dans le dossier distant
            const enumerator = await this.remoteDir.enumerate_children_async(
                Gio.FILE_ATTRIBUTE_STANDARD_NAME,
                Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS,
                GLib.PRIORITY_DEFAULT,
                this.scancancel
            );

            const infos = await enumerator.next_files_async(10000,
            GLib.PRIORITY_DEFAULT, this.scancancel);
            enumerator.close_async(GLib.PRIORITY_DEFAULT, null, null);

            for (const info of infos) {
                const name = info.get_name();
                const isImage = IMAGE_EXTENSIONS.some(ext => name.toLowerCase().endsWith(ext));
                if (isImage) {
                    const file = this.remoteDir.get_child(name);
                    const rez = await this._downloadPicture({
                        name: name,
                        path: file.get_path(), // Chemin local du fichier monté
                    });
                }
            }
            debug("Downloaded " + this.downloaded + " picture(s) in overall.", this.device.name);
            this.downloaded = -1;
            if (this.photoUI) {
                // Refresh the content if photo the window is open
                this.photoUI.showPhotoWindow();
            }
        }
        catch (e) {
                logError(e, 'Failed to download photos');
        }

    }

    connected() {
        log("Photo2 connected");
        for (const action of this._gactions)
        {
            log("Action " + action.name + " enabled");
            action.set_enabled(true);
        }

        this.sftpPlugin = this.device.getPlugin('sftp');

        if (!this.sftpPlugin) {
            debug('Sftp plugin not available for device. No photo',this.device.name);
            return;
        }

        this.downloadPhotos();
    }

    openPhotos() {
        // Called when user clicks "Photos" in menu
        if (!this.sftpPlugin.gmount) {
            debug("Mounting remote mobile filesystem.", this.device.name);
            sftpPlugin.mount();
        }

        if (!this.photoUI) {
            this.photoUI = new PhotoUI(this.device, this.cacheDir);
        }

        this.photoUI.showPhotoWindow();
        this.downloadPhotos();
    }

    handlePacket(packet) {
    }

    stopDownload() {
        debug("Stopping remote mobile filesystem.", this.device.name);
        this.scancancel.cancel();
        this.scancancel = new Gio.Cancellable();
    }

});

export default PhotosPlugin;