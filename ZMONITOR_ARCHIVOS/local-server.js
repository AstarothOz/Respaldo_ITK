/*
 * Servidor local para probar la Fiori contra el OData de SAP.
 * Sin dependencias (solo Node).
 *
 *  - Sirve /webapp como raiz.
 *  - /resources y /test-resources se piden a la CDN de SAPUI5.
 *  - /sap/* se reenvia al sistema SAP (OData, CSRF, cookies).
 *
 * Variables de entorno:
 *   SAP_URL        (requerida) ej. https://mi-sap.empresa.com:44300
 *   SAP_CLIENT     (opcional)  ej. 100  -> agrega sap-client a las llamadas /sap/*
 *   SAP_USER / SAP_PASS (opcionales) si no se definen, el navegador pedira usuario y clave
 *   SAP_INSECURE   (opcional)  "1" para aceptar certificados autofirmados
 *   UI5_VERSION    (opcional)  default 1.120.53 (debe existir en https://ui5.sap.com/versionoverview.html)
 *   PORT           (opcional)  default 8080
 */
"use strict";

const http = require("http");
const https = require("https");
const fs = require("fs");
const path = require("path");
const { URL } = require("url");

const PORT = parseInt(process.env.PORT || "8080", 10);
const SAP_URL = process.env.SAP_URL;
const SAP_CLIENT = process.env.SAP_CLIENT;
const SAP_USER = process.env.SAP_USER;
const SAP_PASS = process.env.SAP_PASS;
const INSECURE = process.env.SAP_INSECURE === "1";
const UI5_VERSION = process.env.UI5_VERSION || "1.120.53";
const UI5_CDN = "https://ui5.sap.com";
const WEBAPP = path.join(__dirname, "webapp");

if (!SAP_URL) {
	console.error("Falta la variable SAP_URL. Ej: $env:SAP_URL='https://host:44300'");
	process.exit(1);
}

const MIME = {
	".html": "text/html; charset=utf-8",
	".js": "application/javascript; charset=utf-8",
	".json": "application/json; charset=utf-8",
	".xml": "application/xml; charset=utf-8",
	".css": "text/css; charset=utf-8",
	".properties": "text/plain; charset=utf-8",
	".png": "image/png",
	".svg": "image/svg+xml",
	".ico": "image/x-icon"
};

function proxy(req, res, targetBase, targetPath, isSap) {
	const target = new URL(targetBase);
	const lib = target.protocol === "https:" ? https : http;

	const headers = Object.assign({}, req.headers);
	headers.host = target.host;
	delete headers.origin;
	delete headers.referer;
	if (!isSap) {
		delete headers.cookie;
		delete headers.authorization;
	}
	if (isSap && SAP_USER) {
		headers.authorization = "Basic " + Buffer.from(SAP_USER + ":" + SAP_PASS).toString("base64");
	}

	const preq = lib.request({
		protocol: target.protocol,
		hostname: target.hostname,
		port: target.port || (target.protocol === "https:" ? 443 : 80),
		method: req.method,
		path: targetPath,
		headers: headers,
		rejectUnauthorized: !INSECURE
	}, function (pres) {
		const rh = Object.assign({}, pres.headers);
		// Las cookies de SAP deben funcionar sobre http://localhost
		if (rh["set-cookie"]) {
			rh["set-cookie"] = rh["set-cookie"].map(function (c) {
				return c.replace(/;\s*secure/ig, "").replace(/;\s*domain=[^;]*/ig, "")
					.replace(/;\s*samesite=[^;]*/ig, "");
			});
		}
		res.writeHead(pres.statusCode, rh);
		pres.pipe(res);
	});

	preq.on("error", function (e) {
		console.error("[proxy] " + req.method + " " + targetPath + " -> " + e.message);
		if (!res.headersSent) {
			res.writeHead(502, { "Content-Type": "text/plain; charset=utf-8" });
		}
		res.end("Error de proxy: " + e.message);
	});
	req.pipe(preq);
}

function serveStatic(req, res, pathname) {
	let rel = decodeURIComponent(pathname);
	if (rel === "/" || rel === "") {
		rel = "/index.html";
	}
	const file = path.normalize(path.join(WEBAPP, rel));
	if (file.indexOf(WEBAPP) !== 0) {
		res.writeHead(403);
		return res.end("Forbidden");
	}
	fs.readFile(file, function (err, data) {
		if (err) {
			res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
			return res.end("No encontrado: " + rel);
		}
		res.writeHead(200, {
			"Content-Type": MIME[path.extname(file).toLowerCase()] || "application/octet-stream",
			"Cache-Control": "no-store"
		});
		res.end(data);
	});
}

http.createServer(function (req, res) {
	const u = new URL(req.url, "http://localhost");
	const p = u.pathname;

	if (p.indexOf("/sap/") === 0) {
		if (SAP_CLIENT && !u.searchParams.has("sap-client")) {
			u.searchParams.set("sap-client", SAP_CLIENT);
		}
		return proxy(req, res, SAP_URL, u.pathname + u.search, true);
	}
	if (p.indexOf("/resources/") === 0 || p.indexOf("/test-resources/") === 0) {
		return proxy(req, res, UI5_CDN, "/" + UI5_VERSION + p + u.search, false);
	}
	serveStatic(req, res, p);
}).listen(PORT, function () {
	console.log("Fiori local:  http://localhost:" + PORT + "/index.html");
	console.log("SAP backend:  " + SAP_URL + (SAP_CLIENT ? " (client " + SAP_CLIENT + ")" : ""));
	console.log("SAPUI5:       " + UI5_CDN + "/" + UI5_VERSION);
});
