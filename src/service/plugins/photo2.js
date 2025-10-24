
import Plugin from '../plugin.js';
import PhotoCache from '../ui/photo_ui.js';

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
    incomingCapabilities: ['kdeconnect.sftp'],
    outgoingCapabilities: [],
    version: 1,
};

const PhotosPlugin = GObject.registerClass({
    GTypeName: 'GSConnectPhotosPlugin',
},
class Photo2Plugin extends Plugin {
    _init(device) {
        super._init(device, 'photo2');

        this.sftpPlugin = null;
        this.cache = new PhotoCache(this.device);
        this.scancancel = new Gio.Cancellable(); // Crée un objet Cancellable
        this.downloaded = -1;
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

            this.downloaded = 0; // Mark the download has started
            this.removedFiles = []; // Initialize the table of removed files to avoid redownloading them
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

            debug(infos.length + " photo(s) to scan", this.device.name);
            for (const info of infos) {
                const name = info.get_name();
                if (this.removedFiles.includes(name)) {
                    debug("Ignoring " + name + " as it is marked deleted.");
                    continue;
                }

                if (name.startsWith(".trashed-")) {
                    continue;
                }

                const isImage = IMAGE_EXTENSIONS.some(ext => name.toLowerCase().endsWith(ext));
                if (isImage) {
                    const rez = await this.cache.downloadPicture(this.remoteDir, name, this.scancancel);
                    if (rez) this.downloaded++;
                }
            }
            if (this.downloaded > 0) debug("Downloaded " + this.downloaded + " picture(s) in overall.", this.device.name);
            this.downloaded = -1;
            this.removedFiles = [];

            // Now purge cache of all pictures that have been deleted in the mobile
            // This cause the photo window to be updated.
            this.cache.purgeMissingFiles(infos);
        }
        catch (e) {
                logError(e, 'Failed to download photos');
        }

    }

    connected() {
        log("Photo2 connected");
        for (const action of this._gactions)
        {
            //log("Action " + action.name + " enabled");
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

        if (!this.cache) {
            this.cache = new PhotoCache(this.device);
        }

        this.cache.showPhotoWindow();
        this.downloadPhotos();
    }

    handlePacket(packet) {
    }

    stopDownload() {
        debug("Stopping remote mobile filesystem.", this.device.name);
        this.scancancel.cancel();
        this.scancancel = new Gio.Cancellable();
    }

    _deleteRemoteFile(remoteFile) {
        return new Promise((resolve, reject) => {
            remoteFile.delete_async(GLib.PRIORITY_DEFAULT, this.scancancel, (file, result) => {
                try {
                    file.delete_finish(result);
                    debug("Deleted remote photo: " + remoteFile.get_basename(), this.device.name);
                    resolve(true);
                } catch (e) {
                    reject(e);
                }
            });
        });
    }

    async deleteRemotePhoto(filename) {
        if (!this.sftpPlugin || !this.sftpPlugin.gmount) {
            debug("Filesystem not mounted. Cannot delete remote photo.", this.device.name);
            return false;
        }

        const remoteFile = this.remoteDir.get_child(filename);
        if (!remoteFile) {
            debug("Remote file does not exist: " + filename, this.device.name);
            return false;
        }

        if (this.downloaded >= 0) {
            // blacklist this file for dowload
            this.removedFiles.push(filename);
        }

        try {
            await this._deleteRemoteFile(remoteFile);
            return true;
        }
        catch(e) {
            logError("Failed to delete remote picture " + remoteFile);
        }
        return false;
    }

});

export default PhotosPlugin;