'use strict';

const { Gtk, GObject, Gio, GLib } = imports.gi;

var PhotoWindow = GObject.registerClass(
class PhotoWindow extends Gtk.Window {
    _init(device, cacheDir) {
        super._init({
            title: _('Photos - ') + device.name,
            default_width: 800,
            default_height: 600,
        });

        this.device = device;
         
        // Dossiers cache
        this.fullDir = Gio.File.new_for_path(GLib.build_filenamev([cacheDir, 'full']));
        this.thumbDir = Gio.File.new_for_path(GLib.build_filenamev([cacheDir, 'thumbs']));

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
        this.populate();

    }

    async populate() {
        try {
            this.flowbox.foreach(child => this.flowbox.remove(child));

            // Liste les fichiers locaux et affiche les vignettes
            const cancellable = new Gio.Cancellable(); // Crée un objet Cancellable
            const enumerator = await this.fullDir.enumerate_children_async(
                Gio.FILE_ATTRIBUTE_STANDARD_NAME,
                Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS,
                GLib.PRIORITY_DEFAULT,
                cancellable);

            const infos = await enumerator.next_files_async(10000,
                GLib.PRIORITY_DEFAULT, cancellable);
            enumerator.close_async(GLib.PRIORITY_DEFAULT, null, null);

            for (const info of infos) {
                const name = info.get_name();
                const thumbPath = this.thumbDir.get_path();
                if (GLib.file_test(thumbPath, GLib.FileTest.EXISTS)) {
                        this._addThumbnail(thumbPath);
                        continue;
                }                
            }
            this.show_all();
        } catch (e) {
            logError(e, 'Failed to populate photos');
        }
    }

    _addThumbnail(path) {
        const image = new Gtk.Image({ pixel_size: 128 });
        image.set_from_file(path);
        this.flowbox.add(image);
    }
});

export default PhotoWindow;