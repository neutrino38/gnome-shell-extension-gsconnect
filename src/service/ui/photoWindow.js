'use strict';

const { Gtk, GObject, Gio, GLib, GdkPixbuf } = imports.gi;

var PhotoWindow = GObject.registerClass(
class PhotoWindow extends Gtk.Window {
    _init(device, sharePlugin, cacheDir) {
        super._init({
            title: _('Photos - ') + device.name,
            default_width: 800,
            default_height: 600,
        });

        this.device = device;
        this.sharePlugin = sharePlugin;
        this.cacheDir = cacheDir;

        // Dossiers cache
        this.fullDir = GLib.build_filenamev([this.cacheDir, 'full']);
        this.thumbDir = GLib.build_filenamev([this.cacheDir, 'thumbs']);
        GLib.mkdir_with_parents(this.fullDir, 0o755);
        GLib.mkdir_with_parents(this.thumbDir, 0o755);

        const scrolled = new Gtk.ScrolledWindow({ vexpand: true });
        this.flowbox = new Gtk.FlowBox({
            selection_mode: Gtk.SelectionMode.NONE,
            homogeneous: false,
            margin: 12,
            row_spacing: 10,
            column_spacing: 10,
        });

        scrolled.add(this.flowbox);
        this.add(scrolled);
        this.show_all();

        this._populate();
    }

    async _populate() {
        try {
            let photos = [];

            if (this.device.connected) {
                photos = await this.sharePlugin.listFiles('sdcard/DCIM/Camera/');
                // Sauvegarde la liste dans un fichier JSON pour usage hors ligne
                const cacheListPath = GLib.build_filenamev([this.cacheDir, 'photos.json']);
                GLib.file_set_contents(cacheListPath, JSON.stringify(photos));
            } else {
                // Mode hors ligne : on lit les métadonnées depuis le cache
                const cacheListPath = GLib.build_filenamev([this.cacheDir, 'photos.json']);
                if (GLib.file_test(cacheListPath, GLib.FileTest.EXISTS)) {
                    const [ok, contents] = GLib.file_get_contents(cacheListPath);
                    if (ok)
                        photos = JSON.parse(contents);
                }
            }

            for (let file of photos) {
                if (!file.name.match(/\.(jpe?g|png|heic|webp)$/i))
                    continue;

                const fullPath = GLib.build_filenamev([this.fullDir, file.name]);
                const thumbPath = GLib.build_filenamev([this.thumbDir, file.name]);

                // Si la vignette existe → on l’utilise directement
                if (GLib.file_test(thumbPath, GLib.FileTest.EXISTS)) {
                    this._addThumbnail(thumbPath);
                    continue;
                }

                // Sinon, on télécharge l’image si elle n’est pas en cache
                if (!GLib.file_test(fullPath, GLib.FileTest.EXISTS)) {
                    if (this.device.connected) {
                        await this._downloadPhoto(file, fullPath);
                    } else {
                        continue; // hors ligne, skip
                    }
                }

                // Crée une vignette à partir du cache local
                await this._createThumbnail(fullPath, thumbPath);
                this._addThumbnail(thumbPath);
            }

            this.show_all();
        } catch (e) {
            logError(e, 'Failed to populate photos');
        }
    }

    async _downloadPhoto(file, destPath) {
        return new Promise((resolve, reject) => {
            this.sharePlugin.receiveFile(file.path, destPath)
                .then(() => resolve())
                .catch(reject);
        });
    }

    async _createThumbnail(srcPath, destPath) {
        try {
            const pixbuf = GdkPixbuf.Pixbuf.new_from_file_at_size(srcPath, 256, 256);
            pixbuf.savev(destPath, 'jpeg', ['quality'], ['85']);
        } catch (e) {
            logError(e, 'Thumbnail generation failed');
        }
    }

    _addThumbnail(path) {
        const image = new Gtk.Image({ pixel_size: 128 });
        image.set_from_file(path);
        this.flowbox.add(image);
    }
});