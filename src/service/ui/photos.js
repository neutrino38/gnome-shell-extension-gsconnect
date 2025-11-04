'use strict';

const { Gtk, Gdk, GObject, Gio, GLib } = imports.gi;

var PhotoWindow = GObject.registerClass(
class PhotoWindow extends Gtk.Window {
    _init(device, fileCache) {
        super._init({
            title: _('Photos - ') + device.name,
            default_width: 800,
            default_height: 600,
        });

        this.device = device;
        this.cache = fileCache;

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

        // GSettings
        this.settings = fileCache.settings;
    }

    async populate() {
        try {
            this.flowbox.foreach(child => this.flowbox.remove(child));

            const infos = await this.cache.listLocalPictures();

            const count = infos.length;
            this.set_title(`Photos - ${this.device.name} (${count})`);

            for (const info of infos) {
                if (GLib.file_test(info.picPath, GLib.FileTest.EXISTS)) {
                    this._addThumbnail(info);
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
                // Delete photo also on the mobile
                this.cache.deletePicture(box._photoName, false, true);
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

        if ( this.settings.get_boolean('delete-enabled') )
        {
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
        }

        menu.show_all();

        return menu;
    }

    _addThumbnail(info) {
        const image = new Gtk.Image({ pixel_size: 128 });
        const path = info.thumbPath;
        image.set_from_file(path);
        // Détecte double-clic
        const box = new Gtk.EventBox();
        box.add(image);
        box._photoPath = info.picPath;
        box._photoName = info.name;

        // Menu contextuel
        const menu = this._buildPictMenu(path, info.picPath, box);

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