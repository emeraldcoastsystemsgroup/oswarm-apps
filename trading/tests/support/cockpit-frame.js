/** CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | 1.62.11: the cockpit's package frame for browser tests (the shell's sandbox string, checked against a kernel platform folder when one is named), and the file a framed download saved.
 */
'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');

/** The cockpit frames a package page with this sandbox: kernel platform/src/pages/cockpit/js/cockpit-view-controller.js, PACKAGE_SURFACE_SANDBOX. */
const PACKAGE_SURFACE_SANDBOX='allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-downloads allow-modals allow-top-navigation-by-user-activation';

/**
 * @description When OSHAL_KERNEL_PLATFORM or STORE_CI_KERNEL_PLATFORM names a kernel platform folder, check that the shell still frames a package page with this sandbox.
 * @returns {boolean} Whether a shell was found and checked.
 */
function checkShellSandbox(){
 const platform=process.env.OSHAL_KERNEL_PLATFORM||process.env.STORE_CI_KERNEL_PLATFORM;
 const file=platform&&path.join(platform,'src/pages/cockpit/js/cockpit-view-controller.js');
 if(!file||!fs.existsSync(file))return false;
 assert.ok(fs.readFileSync(file,'utf8').includes("export const PACKAGE_SURFACE_SANDBOX = '"+PACKAGE_SURFACE_SANDBOX+"';"),'the shell frames a package page with this sandbox');
 return true;
}

/**
 * @description The cockpit page around one package page.
 * @param {string} src The package page's path and query.
 * @returns {string} HTML.
 */
function cockpitFrame(src){
 return '<!doctype html><meta name="viewport" content="width=device-width"><style>body{margin:0}iframe{border:0;width:100%;height:100dvh}</style>'+
  '<iframe title="Trading" sandbox="'+PACKAGE_SURFACE_SANDBOX+'" src="'+String(src).replace(/&/g,'&amp;')+'"></iframe>';
}

/**
 * @description The file a download saved: fails unless the browser finished saving it.
 * @param {object} download Playwright download.
 * @returns {Promise<{url:URL,name:string,bytes:Buffer}>} Where it came from, its suggested name and its bytes.
 */
async function savedFile(download){
 assert.equal(await download.failure(),null,'the browser saved the file');
 const file=await download.path();
 assert.ok(file&&fs.existsSync(file),'the saved file exists');
 return {url:new URL(download.url()),name:download.suggestedFilename(),bytes:fs.readFileSync(file)};
}

module.exports={PACKAGE_SURFACE_SANDBOX,checkShellSandbox,cockpitFrame,savedFile};
