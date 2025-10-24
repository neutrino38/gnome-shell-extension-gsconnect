'use strict';

const { Gtk, Gdk, GObject, Gio, GLib, GdkPixbuf } = imports.gi;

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

            const count = infos.length;
            this.set_title(`Photos - ${this.device.name} (${count})`);

            for (const info of infos) {
                const name = info.get_name();
                const thumbPath = this.thumbDir.get_child(name).get_path();
                const picPath = this.fullDir.get_child(name).get_path();
                if (GLib.file_test(picPath, GLib.FileTest.EXISTS)) {
                    this._addThumbnail(thumbPath, picPath);
                    continue;
                }                
            }
            this.show_all();
        } catch (e) {
            logError(e, 'Failed to populate photos');
        }
    }

    _openPicture(path) {
        try {
            debug("Opening picture " + path, this.device.name);
            Gio.AppInfo.launch_default_for_uri(
                GLib.filename_to_uri(path, null),
                null
            );
        } catch (e) {
            logError(e, `Impossible d’ouvrir la photo : ${path}`);
        }
    }

    _copyPicture(pictPath) {
        debug("Coping picture " + path + " in the clipboard", this.device.name);
        try {
            const clipboard = Gtk.Clipboard.get_default(Gdk.Display.get_default());
            clipboard.set_image(GdkPixbuf.Pixbuf.new_from_file(pictPath));
        } catch (e) {
            logError(e, `Failed to copy ${pictPath} in the clipboard`);
        }
    }

    _deleteFile(filePath) {
        const file = Gio.File.new_for_path(filePath);
        file.delete_async(GLib.PRIORITY_DEFAULT, null, (f, res) => {
            try {
                f.delete_finish(res);
            } catch (e) {
                logError(e, `Failed to delete file ${filePath}`);
            }
        });
        
    }

    _deletePicture(path, pictPath, box) {
        const dialog = new Gtk.MessageDialog({
            transient_for: this,  // la fenêtre parente
            modal: true,
            buttons: Gtk.ButtonsType.YES_NO,
            message_type: Gtk.MessageType.QUESTION,
            text: _("Voulez-vous vraiment supprimer cette photo ?")
        });

        dialog.connect('response', (widget, response) => {
            if (response === Gtk.ResponseType.YES) {
                // Supprime le fichier original
                this._deleteFile(pictPath);

                // Supprime la vignette
                this._deleteFile(path);

                // Retire le widget de la flowbox
                this.flowbox.remove(box);
            }
            dialog.destroy();
        });

        dialog.show();
    }

    _buildPictMenu(path, pictPath, box) {
        const menu = new Gtk.Menu();
        const openItem = new Gtk.MenuItem({ label: "Ouvrir" });
        openItem.connect('activate', () => {
            this._openPicture(pictPath);
        });
        menu.append(openItem);

        // Ouvrir le répertoire contenant la photo
        const openDirItem = new Gtk.MenuItem({ label: "Ouvrir le répertoire" });
        openDirItem.connect('activate', () => {
            try {
                // Utilise Nautilus pour ouvrir le dossier et sélectionner le fichier
                const cmd = `nautilus --select "${pictPath}"`;
                GLib.spawn_command_line_async(cmd);
            } catch (e) {
                logError(e, `Impossible d'ouvrir le répertoire pour : ${pictPath}`);
            }
        });
        menu.append(openDirItem);

        const copyItem = new Gtk.MenuItem({ label: "Copier" });
        copyItem.connect('activate', () => {
            try {
                const clipboard = Gtk.Clipboard.get_default(Gdk.Display.get_default());
                clipboard.set_image(GdkPixbuf.Pixbuf.new_from_file(pictPath));
            } catch (e) {
                logError(e, `Erreur lors de la copie dans le presse-papier : ${pictPath}`);
            }
        });
        menu.append(copyItem);

        // Action Supprimer
        const deleteItem = new Gtk.MenuItem({ label: "Supprimer" });
        deleteItem.connect('activate', () => {
            try {
                this._deletePicture(path, pictPath, box);

            } catch (e) {
                logError(e, `Erreur lors de la suppression : ${pictPath}`);
            }
        });
        menu.append(deleteItem);

        menu.show_all();

        return menu;
    }

    _addThumbnail(path, pictPath) {
        const image = new Gtk.Image({ pixel_size: 128 });
        image.set_from_file(path);
        // Détecte double-clic
        const box = new Gtk.EventBox();
        box.add(image);
        box._photoPath = pictPath;

        // Menu contextuel
        const menu = this._buildPictMenu(path, pictPath, box);

        box.add_events(
            Gdk.EventMask.BUTTON_PRESS_MASK |  
            Gdk.EventMask.DOUBLE_BUTTON_PRESS_MASK
        );

        box.connect('button-press-event', (widget, event) => {
            switch(event.type) {
                case Gdk.EventType._2BUTTON_PRESS:
                    menu.popup_at_pointer(event);
                    break;
            }
            return true;
        });
        this.flowbox.add(box);
    }
});

export default PhotoWindow;