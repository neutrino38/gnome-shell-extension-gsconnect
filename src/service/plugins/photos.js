
import GObject from 'gi://GObject';
import Plugin from '../plugin.js';

'use strict';

const { Gio, GObject } = imports.gi;

export const Metadata = {
    id: 'org.gnome.Shell.Extensions.GSConnect.Plugin.Photos',
    name: _('Photos'),
    description: _('Browse and view photos from your phone'),
    actions: {
        openPhotos: {
            label: _('Photos'),
            icon_name: 'image-x-generic-symbolic',
            parameter_type: null,
        },
    },
    incomingPackets: [],
    outgoingPackets: [],
    version: 1,
};

const PhotosPlugin = GObject.registerClass({
    GTypeName: 'GSConnectPhotosPlugin',
},
class PhotosPlugin extends Plugin {
    _init(device) {
        super._init(device, 'photos');
    }

    openPhotos() {
        // Called when user clicks "Photos" in menu
        const PhotoUI = imports.service.ui.photo_ui;
        const photoUI = new PhotoUI.PhotoUI(this.device);
        photoUI.showPhotoWindow();
    }
});

export default PhotosPlugin;