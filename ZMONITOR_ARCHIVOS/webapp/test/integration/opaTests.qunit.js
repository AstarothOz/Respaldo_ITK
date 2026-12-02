/* global QUnit */
QUnit.config.autostart = false;

sap.ui.getCore().attachInit(function () {
	"use strict";

	sap.ui.require([
		"ZMONITOR/ZMONITOR_ARCHIVOS/test/integration/AllJourneys"
	], function () {
		QUnit.start();
	});
});