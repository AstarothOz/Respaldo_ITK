sap.ui.define([
	"sap/ui/core/mvc/Controller",
	"../model/formatterCt",
	"sap/ui/core/routing/History",
	"sap/ui/core/UIComponent",
	"sap/ui/model/Filter",
	"sap/ui/model/FilterOperator",
	"sap/m/MessageToast",
	"sap/m/MessageBox"
 
], function (Controller,
			 formatterCt,
			 History, 
			 UIComponent, 
			 Filter, 
			 FilterOperator, 
			 MessageToast,
			 MessageBox) {
	"use strict";

	return Controller.extend("ZMONITOR.ZMONITOR_ARCHIVOS.controller.View1", {
	formatterJH: formatterCt,
		onInit: function () {
			
			this._oSplitApp = this.byId("showPagDetails");

			this.oRouter = sap.ui.core.UIComponent.getRouterFor(this);
			
			// La ruta del manifest se llama "RouteView1"
			var oRoute = this.oRouter && this.oRouter.getRoute("RouteView1");
			if (oRoute) {
				oRoute.attachPatternMatched(this.onObjectMatched, this);
			}
		
			var oData = {
				usuariosauth: [{
					contrato_proveedor: ""
				}]
			};
			var oModel = new sap.ui.model.json.JSONModel(oData);
			this.getView().setModel(oModel, "model1");
			
			var oViewModel = new sap.ui.model.json.JSONModel({
				observaciones: "",
				comentarioHabilitado: false,
				// Propiedades que usa View1.view.xml
				mensajeError: "",
				totalContratos: 0,
				totalFacturas: 0,
				tituloFacturas: "",
				facturas: []
            });
            
            this.getView().setModel(oViewModel, "view");

			// Muestra en la vista los errores de carga del servicio OData
			var oODataModel = this.getOwnerComponent().getModel("sol_auth");
			if (oODataModel) {
				oODataModel.attachMetadataFailed(function () {
					oViewModel.setProperty("/mensajeError", "No se pudo cargar el metadata del servicio OData.");
				});
				oODataModel.attachRequestFailed(function (oEvent) {
					var oResp = oEvent.getParameter("response") || {};
					var sMsg = "Error al consumir el servicio OData (" + (oResp.statusCode || "") + ").";
					try {
						sMsg = JSON.parse(oResp.responseText).error.message.value;
					} catch (e) {
						// se conserva el mensaje generico
					}
					oViewModel.setProperty("/mensajeError", sMsg);
				});
			}
		},

		/* ===================== Formatters usados por la vista ===================== */
		formatFecha: function (vFecha) {
			if (!vFecha) {
				return "";
			}
			var oFormat = sap.ui.core.format.DateFormat.getDateInstance({
				pattern: "dd/MM/yyyy",
				UTC: true
			});
			return oFormat.format(vFecha instanceof Date ? vFecha : new Date(vFecha));
		},

		formatMonto: function (vMonto) {
			if (vMonto === null || vMonto === undefined || vMonto === "") {
				return "";
			}
			var oFormat = sap.ui.core.format.NumberFormat.getFloatInstance({
				minFractionDigits: 2,
				maxFractionDigits: 2
			});
			return oFormat.format(parseFloat(vMonto));
		},

		/* ===================== Filtros / lista de contratos ===================== */
		onBuscar: function () {
			var aFilters = [];
			var sContrato = this.byId("fltContrato").getValue().trim();
			var sUsuario = this.byId("fltUsuario").getValue().trim();
			var sSociedad = this.byId("fltSociedad").getValue().trim();
			var oFecha = this.byId("fltFecha");
			var sUnidad = this.byId("fltUnidadNegocio").getSelectedKey();

			if (sContrato) {
				aFilters.push(new Filter("IdContrato", FilterOperator.Contains, sContrato));
			}
			if (sUsuario) {
				aFilters.push(new Filter("Usuario", FilterOperator.Contains, sUsuario));
			}
			if (sSociedad) {
				aFilters.push(new Filter("Sociedad", FilterOperator.EQ, sSociedad));
			}
			if (oFecha.getDateValue() && oFecha.getSecondDateValue()) {
				aFilters.push(new Filter("Fecha", FilterOperator.BT, oFecha.getDateValue(), oFecha.getSecondDateValue()));
			}
			if (sUnidad && sUnidad !== "ALL") {
				aFilters.push(new Filter("Unidad_negocio", FilterOperator.EQ, sUnidad));
			}

			this.getView().getModel("view").setProperty("/mensajeError", "");
			var oBinding = this.byId("authPagosList").getBinding("items");
			if (oBinding) {
				oBinding.filter(aFilters, "Application");
			}
			this.onCerrarFacturas();
		},

		onLimpiarFiltros: function () {
			this.byId("fltContrato").setValue("");
			this.byId("fltUsuario").setValue("");
			this.byId("fltSociedad").setValue("");
			this.byId("fltFecha").setValue("");
			this.byId("fltUnidadNegocio").setSelectedKey("ALL");
			this.onBuscar();
		},

		onActualizar: function () {
			this.getView().getModel("view").setProperty("/mensajeError", "");
			this.getView().getModel("sol_auth").refresh(true);
		},

		/* ===================== Actualizar documento del contrato ===================== */
		onActualizarContrato: function (oEvent) {
			var oContext = oEvent.getSource().getBindingContext("sol_auth");
			if (!oContext) {
				MessageToast.show("No se encontro el contrato seleccionado.");
				return;
			}
			var oContrato = oContext.getObject();

			// Input file temporal que abre la ventana de seleccion de archivo
			var oInput = document.createElement("input");
			oInput.type = "file";
			oInput.style.display = "none";
			document.body.appendChild(oInput);

			oInput.addEventListener("change", function () {
				var oFile = oInput.files && oInput.files[0];
				document.body.removeChild(oInput);
				if (!oFile) {
					return;
				}
				this._archivoABase64(oFile).then(function (sBase64) {
					// Payload para el POST a ContratoSet (ajustar nombres si el metadata difiere)
					var oPayload = {
						IdContrato: oContrato.IdContrato,
						Nombre_docto: oFile.name,
						TipoArchivo: oFile.type,
						ArchivoBase64: sBase64
					};
					this._enviarContrato(oPayload);
				}.bind(this)).catch(function () {
					MessageBox.error("No fue posible leer el archivo seleccionado.");
				});
			}.bind(this));

			oInput.click();
		},

		// >>> LLAMADA OData: POST (create) a la entidad /ContratoSet del modelo "sol_auth"
		_enviarContrato: function (oPayload) {
			var oModel = this.getView().getModel("sol_auth");

			sap.ui.core.BusyIndicator.show(0);
			oModel.create("/ContratoSet", oPayload, {
				success: function () {
					sap.ui.core.BusyIndicator.hide();
					oModel.refresh(true);
					MessageToast.show("Contrato " + oPayload.IdContrato + " actualizado correctamente.");
				},
				error: function (oError) {
					sap.ui.core.BusyIndicator.hide();
					var sMsg = "Ocurrió un error al actualizar el contrato.";
					try {
						sMsg = JSON.parse(oError.responseText).error.message.value;
					} catch (e) {
						// se conserva el mensaje generico
					}
					MessageBox.error(sMsg, { title: "Error en SAP" });
				}
			});
		},

		/* ===================== Actualizar documento de la factura ===================== */
		onActualizarFactura: function (oEvent) {
			var oContext = oEvent.getSource().getBindingContext("view");
			if (!oContext) {
				MessageToast.show("No se encontro la factura seleccionada.");
				return;
			}
			var oFactura = oContext.getObject();

			// Input file temporal que abre la ventana de seleccion de archivo
			var oInput = document.createElement("input");
			oInput.type = "file";
			oInput.style.display = "none";
			document.body.appendChild(oInput);

			oInput.addEventListener("change", function () {
				var oFile = oInput.files && oInput.files[0];
				document.body.removeChild(oInput);
				if (!oFile) {
					return;
				}
				this._archivoABase64(oFile).then(function (sBase64) {
					// Payload para el POST a FacturaSet (ajustar nombres si el metadata difiere)
					var oPayload = {
						IdFactura: oFactura.IdFactura,
						IdContrato: oFactura.IdContrato || this._sContratoActual,
						Folio: oFactura.Folio,
						TipoArchivo: oFile.type,
						ArchivoBase64: sBase64
					};
					this._enviarFactura(oPayload);
				}.bind(this)).catch(function () {
					MessageBox.error("No fue posible leer el archivo seleccionado.");
				});
			}.bind(this));

			oInput.click();
		},

		// >>> LLAMADA OData: POST (create) a la entidad /FacturaSet del modelo "sol_auth"
		_enviarFactura: function (oPayload) {
			var oModel = this.getView().getModel("sol_auth");

			sap.ui.core.BusyIndicator.show(0);
			oModel.create("/FacturaSet", oPayload, {
				success: function () {
					sap.ui.core.BusyIndicator.hide();
					MessageToast.show("Factura " + (oPayload.Folio || oPayload.IdFactura) + " actualizada correctamente.");
					this._recargarFacturas();
				}.bind(this),
				error: function (oError) {
					sap.ui.core.BusyIndicator.hide();
					var sMsg = "Ocurrió un error al actualizar la factura.";
					try {
						sMsg = JSON.parse(oError.responseText).error.message.value;
					} catch (e) {
						// se conserva el mensaje generico
					}
					MessageBox.error(sMsg, { title: "Error en SAP" });
				}
			});
		},

		/* ===================== Borrar factura ===================== */
		onBorrarFactura: function (oEvent) {
			var oContext = oEvent.getSource().getBindingContext("view");
			if (!oContext) {
				MessageToast.show("No se encontro la factura seleccionada.");
				return;
			}
			var oFactura = oContext.getObject();

			MessageBox.confirm("¿Desea borrar la factura " + (oFactura.Folio || oFactura.IdFactura) + "?", {
				title: "Confirmar borrado",
				actions: [MessageBox.Action.DELETE, MessageBox.Action.CANCEL],
				emphasizedAction: MessageBox.Action.DELETE,
				onClose: function (sAction) {
					if (sAction === MessageBox.Action.DELETE) {
						this._eliminarFactura(oFactura);
					}
				}.bind(this)
			});
		},

		// >>> LLAMADA OData: DELETE sobre la entidad /FacturaSet del modelo "sol_auth"
		_eliminarFactura: function (oFactura) {
			var oModel = this.getView().getModel("sol_auth");
			// Las facturas viven en el modelo JSON "view", por eso se arma la ruta con la clave
			// (ajustar las propiedades de clave si el metadata de FacturaSet es distinto)
			// Se prefiere la ruta de __metadata.uri, que trae la clave real definida por el servicio.
			var sUri = oFactura.__metadata && oFactura.__metadata.uri;
			var aMatch = sUri && sUri.match(/(FacturaSet\(.*\))$/);
			var sPath;
			if (aMatch) {
				sPath = "/" + aMatch[1];
			} else {
				// Respaldo: clave compuesta en UN solo objeto (createKey ignora un tercer parametro)
				sPath = oModel.createKey("/FacturaSet", {
					IdContrato: oFactura.IdContrato || this._sContratoActual,
					IdFactura: oFactura.IdFactura
				});
			}
			console.log("Borrar factura", oFactura, sPath);

			sap.ui.core.BusyIndicator.show(0);
			oModel.remove(sPath, {
				success: function () {
					sap.ui.core.BusyIndicator.hide();
					MessageToast.show("Factura " + (oFactura.Folio || oFactura.IdFactura) + " borrada correctamente.");
					this._recargarFacturas();
				}.bind(this),
				error: function (oError) {
					sap.ui.core.BusyIndicator.hide();
					var sMsg = "Ocurrió un error al borrar la factura.";
					try {
						sMsg = JSON.parse(oError.responseText).error.message.value;
					} catch (e) {
						// se conserva el mensaje generico
					}
					MessageBox.error(sMsg, { title: "Error en SAP" });
				}
			});
		},

		// Vuelve a leer las facturas del contrato abierto
		_recargarFacturas: function () {
			var sIdContrato = this._sContratoActual;
			if (!sIdContrato) {
				return;
			}
			var oViewModel = this.getView().getModel("view");
			this.getView().getModel("sol_auth").read("/ContratoSet", {
				filters: [new Filter("IdContrato", FilterOperator.EQ, sIdContrato)],
				urlParameters: { "$expand": "Contrato_facturas" },
				success: function (oData) {
					if (this._sContratoActual !== sIdContrato) {
						return;
					}
					var oContrato = (oData.results && oData.results[0]) || {};
					oViewModel.setProperty("/facturas", (oContrato.Contrato_facturas && oContrato.Contrato_facturas.results) || []);
				}.bind(this)
			});
		},

		/* ===================== Borrar contrato ===================== */
		onBorrarContrato: function (oEvent) {
			var oContext = oEvent.getSource().getBindingContext("sol_auth");
			if (!oContext) {
				MessageToast.show("No se encontro el contrato seleccionado.");
				return;
			}
			var sIdContrato = oContext.getProperty("IdContrato");
			var sPath = oContext.getPath();

			MessageBox.confirm("¿Desea borrar el contrato " + sIdContrato + "?", {
				title: "Confirmar borrado",
				actions: [MessageBox.Action.DELETE, MessageBox.Action.CANCEL],
				emphasizedAction: MessageBox.Action.DELETE,
				onClose: function (sAction) {
					if (sAction === MessageBox.Action.DELETE) {
						this._eliminarContrato(sPath, sIdContrato);
					}
				}.bind(this)
			});
		},

		// >>> LLAMADA OData: DELETE sobre la entidad /ContratoSet del modelo "sol_auth"
		_eliminarContrato: function (sPath, sIdContrato) {
			var oModel = this.getView().getModel("sol_auth");

			sap.ui.core.BusyIndicator.show(0);
			oModel.remove(sPath, {
				success: function () {
					sap.ui.core.BusyIndicator.hide();
					if (this._sContratoActual === sIdContrato) {
						this.onCerrarFacturas();
					}
					oModel.refresh(true);
					MessageToast.show("Contrato " + sIdContrato + " borrado correctamente.");
				}.bind(this),
				error: function (oError) {
					sap.ui.core.BusyIndicator.hide();
					var sMsg = "Ocurrió un error al borrar el contrato.";
					try {
						sMsg = JSON.parse(oError.responseText).error.message.value;
					} catch (e) {
						// se conserva el mensaje generico
					}
					MessageBox.error(sMsg, { title: "Error en SAP" });
				}
			});
		},

		// Lee un archivo y devuelve una promesa con su contenido en Base64 (sin el prefijo data:)
		_archivoABase64: function (oFile) {
			return new Promise(function (resolve, reject) {
				var oReader = new FileReader();
				oReader.onload = function () {
					var sResultado = oReader.result || "";
					resolve(sResultado.substring(sResultado.indexOf(",") + 1));
				};
				oReader.onerror = reject;
				oReader.readAsDataURL(oFile);
			});
		},

		onContratosUpdateFinished: function (oEvent) {
			var iTotal = oEvent.getParameter("total") || 0;
			this.getView().getModel("view").setProperty("/totalContratos", iTotal);
		},

		/* ===================== Facturas del contrato ===================== */
		onContratoSelect: function (oEvent) {
			var oItem = oEvent.getParameter("listItem");
			var oContext = oItem && oItem.getBindingContext("sol_auth");
			if (!oContext) {
				return;
			}
			var oViewModel = this.getView().getModel("view");
			var sIdContrato = oContext.getProperty("IdContrato");

			this.byId("panelFacturas").setVisible(true);
			oViewModel.setProperty("/facturas", []);
			oViewModel.setProperty("/totalFacturas", 0);
			oViewModel.setProperty("/mensajeError", "");
			oViewModel.setProperty("/tituloFacturas", "Facturas del contrato " + sIdContrato);

			// Las facturas se consultan al OData solo al hacer click en el contrato.
			// ContratoSet no es direccionable por clave, por eso se filtra por IdContrato con expand.
			this._sContratoActual = sIdContrato;
			var oPanel = this.byId("panelFacturas");
			oPanel.setBusy(true);

			this.getView().getModel("sol_auth").read("/ContratoSet", {
				filters: [new Filter("IdContrato", FilterOperator.EQ, sIdContrato)],
				urlParameters: { "$expand": "Contrato_facturas" },
				success: function (oData) {
					// Ignora respuestas de un contrato que ya no es el seleccionado
					if (this._sContratoActual !== sIdContrato) {
						return;
					}
					oPanel.setBusy(false);
					var oContrato = (oData.results && oData.results[0]) || {};
					var aFacturas = (oContrato.Contrato_facturas && oContrato.Contrato_facturas.results) || [];
					oViewModel.setProperty("/facturas", aFacturas);
				}.bind(this),
				error: function () {
					if (this._sContratoActual !== sIdContrato) {
						return;
					}
					oPanel.setBusy(false);
					oViewModel.setProperty("/facturas", []);
				}.bind(this)
			});
		},

		onFacturasUpdateFinished: function (oEvent) {
			var iTotal = oEvent.getParameter("total") || 0;
			this.getView().getModel("view").setProperty("/totalFacturas", iTotal);
		},

		onCerrarFacturas: function () {
			var oPanel = this.byId("panelFacturas");
			if (oPanel) {
				oPanel.setBusy(false);
				oPanel.setVisible(false);
			}
			this._sContratoActual = null;
			this.getView().getModel("view").setProperty("/facturas", []);
			var oTable = this.byId("authPagosList");
			if (oTable) {
				oTable.removeSelections(true);
			}
			this.getView().getModel("view").setProperty("/totalFacturas", 0);
		},
 

		/* ===================== Codigo original ===================== */
			onLiveSearch: function(oEvent) {
			var aFilters = [];
		    var sQuery = oEvent.getSource().getValue();
		
		    if (sQuery && sQuery.length > 0) {
		    	
		        var oFilter = new Filter({
		            filters: [
		                new Filter({
		                    path: 'folio',
		                    operator: FilterOperator.Contains,
		                    value1: sQuery
		                })
		            ],
		            and: false 
		        });
		
		        aFilters.push(oFilter);
		    }
		
		    var oList = this.byId("authPagosList");
		    var oBinding = oList.getBinding("items");
		
		    oBinding.filter(aFilters, "Application");
		},
		
		onObjectMatched: function () {
			if (this._oSplitApp) {
				this._oSplitApp.toDetail(this.byId("emptyDetail"));
			}
		},
		onDetailsAuth: function(oEvent) {
			
			var oBindingContext = oEvent.getSource().getBindingContext("sol_auth");
            
			var path = oEvent.getSource().getBindingContext("sol_auth").getPath();
			
			this.byId("authDetail").bindElement("sol_auth>" + path);
			this._oSplitApp.toDetail(this.byId("authDetail"));
			
			var path = oEvent.getSource().getBindingContext("sol_auth").getPath();

			var itemPressed = oEvent.getSource();
			var oContext = itemPressed.getBindingContext("sol_auth");
			
			if (oContext) {
			    //var sComentarioBackend = oContext.getProperty("comentario");
			
			    var oViewModel = this.getView().getModel("view");
			    
			    //oViewModel.setProperty("/observaciones", sComentarioBackend);
			    
			    //oViewModel.setProperty("/comentarioHabilitado", false);
			    
			}
			
			var oView = this.getView();
			
			var aUsuariosAuth = [];

			this.getView().getModel("sol_auth").read(oContext.sPath + "/ToUsuarios", {
				success: function (data) {
					// console.log(data.results);

					var usuarioAuthObject = {};

					data.results.forEach((item, index, array) => {
						usuarioAuthObject = {
							contrato_proveedor: item.contrato_proveedor
						};

						aUsuariosAuth.push(usuarioAuthObject);

					});

					//Establecer body final
					var body = {
						usuariosauth: aUsuariosAuth
					};

					this.getView().getModel("model1").setProperty("/usuariosauth", aUsuariosAuth);

				}.bind(this),
				error: function (e) {
					aUsuariosAuth = [];
				}

			});
			
		},
	 
			onAutorizar: function(oEvent) {
			var oViewModel = this.getView().getModel("view");
    		//var sObservaciones = oViewModel.getProperty("/observaciones");
    		
    		/*if (!sObservaciones || sObservaciones.trim() === "") {
		        sap.m.MessageBox.warning("Por favor, ingrese un comentario antes de continuar.", {
		            title: "Comentario Obligatorio"
		        });
		        return;
		    }*/
		    
		    //var oContext = this.getView().getBindingContext("sol_auth");
		    var oContext = this.byId("authDetail").getBindingContext("sol_auth");
    
		    if (!oContext) {
		        sap.m.MessageBox.error("Error");
		        return;
		    }
		    
		    var oDatosFolio = oContext.getObject();
		    
		    var oPayload = {
		        contrato_proveedor: oDatosFolio.contrato_proveedor, 
		        folio: oDatosFolio.folio,
		        tipo_ped: oDatosFolio.tipo_ped,     
		        //comentario: sObservaciones,
		        status_auth: "AUTORIZADO"                              
    		};
    		
    		//console.log(oPayload);
		    var oDataModel = this.getView().getModel("sol_auth");
    
		    sap.ui.core.BusyIndicator.show(0);
		    
		    oDataModel.create("/HeaderSet", oPayload, {
		        success: function (oData, oResponse) {
		            sap.ui.core.BusyIndicator.hide();
		            oDataModel.refresh(true);
		            
		            var sMessageFIGenerado = oData.message_fi;
					
					var sMensajeExito = "El folio " + oDatosFolio.folio + " fue AUTORIZADO correctamente.";
					
					if (sMessageFIGenerado && sMessageFIGenerado.trim() !== "") {
					    sMensajeExito += "\n\n" + sMessageFIGenerado;
					}
					
					sap.m.MessageBox.success(sMensajeExito, {
					    title: "Éxito",
					    onClose: function () {
					        oViewModel.setProperty("/observaciones", "");
					        
					        var oSplitApp = this.byId("showPagDetails");
					
					        if (oSplitApp) {
					            oSplitApp.toDetail(this.byId("emptyDetail"));
					        }
					        
					    }.bind(this)
					});
		            
		        }.bind(this),
		        error: function (oError) {
		            sap.ui.core.BusyIndicator.hide();
		            
		            var sErrorMsg = "Ocurrió un error al intentar autorizar el documento.";
		            try {
		                var oErrorResponse = JSON.parse(oError.responseText);
		                sErrorMsg = oErrorResponse.error.message.value;
		            } catch (e) {
		            	
		            }
		            
		            sap.m.MessageBox.error(sErrorMsg, { title: "Error en SAP" });
		        }
		    });
		    
		},
		onRechazar: function(oEvent) {
			var oViewModel = this.getView().getModel("view");
    		var sObservaciones = oViewModel.getProperty("/observaciones");
    		
    		/*
    		if (!sObservaciones || sObservaciones.trim() === "") {
		        sap.m.MessageBox.warning("Por favor, ingrese un motivo de Rechazo", {
		            title: "Comentario Obligatorio"
		        });
		        return;
		    }*/
		    /*var bHabilitado = oViewModel.getProperty("/comentarioHabilitado");
    
		    if (!bHabilitado) {
		        oViewModel.setProperty("/comentarioHabilitado", true);
		        
		        //
		        oViewModel.setProperty("/observaciones", "");
		        
		        sap.m.MessageToast.show("Por favor, ingrese el motivo de rechazo en los comentarios.");
		        this.byId("inputObservaciones").focus();
		        
		        return;
		    }*/
			/*
		    if (!sObservaciones || sObservaciones.trim().length === 0) {
		        sap.m.MessageBox.error("El comentario es obligatorio para rechazar la solicitud.");
		        return;
		    }*/
		    
		    //var oContext = this.getView().getBindingContext("sol_auth");
		    var oContext = this.byId("authDetail").getBindingContext("sol_auth");
    
		    if (!oContext) {
		        sap.m.MessageBox.error("Error");
		        return;
		    }
		    
		    var oDatosFolio = oContext.getObject();
		    
		    var oPayload = {
		        contrato_proveedor: oDatosFolio.contrato_proveedor, 
		        folio: oDatosFolio.folio,
		        tipo_ped: oDatosFolio.tipo_ped,     
		        //comentario: sObservaciones,
		        status_auth: "RECHAZADO"                              
    		};
    		
    		//console.log(oPayload);
		    var oDataModel = this.getView().getModel("sol_auth");
    
		    sap.ui.core.BusyIndicator.show(0);
		    
		    oDataModel.create("/HeaderSet", oPayload, {
		        success: function (oData, oResponse) {
		            sap.ui.core.BusyIndicator.hide();
		            oDataModel.refresh(true);
		            
		            sap.m.MessageBox.success("El folio " + oDatosFolio.folio + " fue RECHAZADO correctamente.", {
		                title: "Éxito",
		                onClose: function () {
		                    oViewModel.setProperty("/observaciones", "");
		                    
		                    var oSplitApp = this.byId("showPagDetails");
                    
		                    if (oSplitApp) {
		                        oSplitApp.toDetail(this.byId("emptyDetail"));
		                    }
		                    
		                    
		                }.bind(this)
		            });
		        }.bind(this),
		        error: function (oError) {
		            sap.ui.core.BusyIndicator.hide();
		            
		            var sErrorMsg = "Ocurrió un error al intentar rechazar el documento.";
		            try {
		                var oErrorResponse = JSON.parse(oError.responseText);
		                sErrorMsg = oErrorResponse.error.message.value;
		            } catch (e) {
		            	
		            }
		            
		            sap.m.MessageBox.error(sErrorMsg, { title: "Error en SAP" });
		        }
		    });
		    
		},
			onDescarga: function (oEvent) {
			    var oIcon = oEvent.getSource();
			    var oContext = oIcon.getBindingContext("sol_auth");
			    if (!oContext) {
			        sap.m.MessageToast.show("No se encontro el folio seleccionado.");
			        return;
			    }

			    var oModel = this.getView().getModel("sol_auth");
			    var sContratoPath = oContext.getPath() + "/ToDescarga";

			    sap.ui.core.BusyIndicator.show(0);

			    // Lee la navegacion ToContrato (1:1) para obtener el contenido del documento
			    oModel.read(sContratoPath, {
			        success: function (oData) {
			            sap.ui.core.BusyIndicator.hide();
			            this._abrirDocumento(oData);
			        }.bind(this),
			        error: function () {
			            sap.ui.core.BusyIndicator.hide();
			            sap.m.MessageToast.show("No fue posible obtener el documento del contrato.");
			        }
			    });
			},
				onDescarga_factura: function (oEvent) {
						var oContext = oEvent.getSource().getBindingContext("view");
						if (!oContext) {
							sap.m.MessageToast.show("No se encontro la factura seleccionada.");
							return;
						}
						var oFactura = oContext.getObject();   // IdFactura, Folio, TipoArchivo, ArchivoBase64
						this._abrirDocumento_factura(oFactura);
					},

			_abrirDocumento: function (oData) {
			    var sHexData = oData && oData.Xstring;
			    var sNombre = (oData && oData.claveContrato) || "Documento.pdf";
			    var sMime = (oData && oData.mimetype) || "application/pdf";

			    if (!sHexData) {
			        sap.m.MessageToast.show("No hay datos de archivo para descargar.");
			        return;
			    }

			    // Convierte la cadena hexadecimal a Uint8Array
			    var aBytes = new Uint8Array(sHexData.match(/.{1,2}/g).map(function (sByte) {
			        return parseInt(sByte, 16);
			    }));

			    var oBlob = new Blob([aBytes], { type: sMime });
			    var sUrl = URL.createObjectURL(oBlob);

			    // Abre el documento en una pestana nueva
			    var oWin = window.open(sUrl, "_blank");

			    // Fallback: si el navegador bloquea la pestana, fuerza la descarga
			    if (!oWin) {
			        var oLink = document.createElement("a");
			        oLink.href = sUrl;
			        oLink.download = sNombre;
			        document.body.appendChild(oLink);
			        oLink.click();
			        document.body.removeChild(oLink);
			    }

			    // Libera la URL temporal despues de un breve lapso
			    setTimeout(function () {
			        URL.revokeObjectURL(sUrl);
			    }, 60000);
			},
			_abrirDocumento_factura: function (oData) {
			    var sHexData = oData && oData.ArchivoBase64;
			    var sNombre = (oData && oData.Folio) || "Documento.pdf";
			    var sMime = (oData && oData.mimetype) || "application/pdf";

			    if (!sHexData) {
			        sap.m.MessageToast.show("No hay datos de archivo para descargar.");
			        return;
			    }

			    // Convierte la cadena hexadecimal a Uint8Array
			    var aBytes = new Uint8Array(sHexData.match(/.{1,2}/g).map(function (sByte) {
			        return parseInt(sByte, 16);
			    }));

			    var oBlob = new Blob([aBytes], { type: sMime });
			    var sUrl = URL.createObjectURL(oBlob);

			    // Abre el documento en una pestana nueva
			    var oWin = window.open(sUrl, "_blank");

			    // Fallback: si el navegador bloquea la pestana, fuerza la descarga
			    if (!oWin) {
			        var oLink = document.createElement("a");
			        oLink.href = sUrl;
			        oLink.download = sNombre;
			        document.body.appendChild(oLink);
			        oLink.click();
			        document.body.removeChild(oLink);
			    }

			    // Libera la URL temporal despues de un breve lapso
			    setTimeout(function () {
			        URL.revokeObjectURL(sUrl);
			    }, 60000);
			}
		
		 
	});
});
