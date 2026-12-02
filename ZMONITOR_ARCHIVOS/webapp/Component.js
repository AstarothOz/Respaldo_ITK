sap.ui.define([
	"sap/ui/core/UIComponent",
	"sap/ui/Device",
	"ZMONITOR/ZMONITOR_ARCHIVOS/model/models"
], function (UIComponent, Device, models) {
	"use strict";

	return UIComponent.extend("ZMONITOR.ZMONITOR_ARCHIVOS.Component", {

		metadata: {
			manifest: "json"
		},

		/**
		 * The component is initialized by UI5 automatically during the startup of the app and calls the init method once.
		 * @public
		 * @override
		 */
		init: function () {
			// call the base component's init function
			UIComponent.prototype.init.apply(this, arguments);

			// enable routing
			this.getRouter().initialize();

			// set the device model
			this.setModel(models.createDeviceModel(), "device");

			// SAP rechaza con 403 las peticiones de escritura sin X-Requested-With (validacion CSRF de ICF)
			var oODataModel = this.getModel("sol_auth");
			if (oODataModel) {
				oODataModel.setHeaders({
					"X-Requested-With": "XMLHttpRequest"
				});
			}
		}
	});
});