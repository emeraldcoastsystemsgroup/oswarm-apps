import {existsSync} from 'node:fs';
import {resolve} from 'node:path';
import {requireRuntime} from './runtime.mjs';
import {mountWindow,windowKernel} from '../../../scripts/one-chat-window/kernel-window.mjs';
const express=requireRuntime('express');
// Named, never looked for: the platform beside a clone is whatever that checkout holds at the moment, not the platform production runs.
const named=process.env.OSHAL_KERNEL_PLATFORM||process.env.OSHAL_PLATFORM_ROOT;
if(!named||!existsSync(resolve(named,'src/shared/ui/js/editor-foundation.js')))throw new Error('Publishing browser cases need a kernel platform folder holding src/shared/ui (got '+JSON.stringify(named??null)+'): OSHAL_KERNEL_PLATFORM, which the store gate sets to its pin, or OSHAL_PLATFORM_ROOT by hand');
const platform=resolve(named);

/**
 * @description Mount the shared editor assets, the native card alias and the one chat window with its stand-in kernel.
 * The native alias serves the existing presenter; it is not a file under src/shared/ui.
 * @param {object} app The fixture's Express app.
 * @param {object} [kernel] The stand-in kernel behind the window (windowKernel); a fresh one answering "Done." by default.
 * @returns {object} The stand-in kernel.
 */
export function mountSharedEditor(app,kernel=windowKernel()){
 app.get('/shared/ui/js/package-tool-cards.js',(_request,response)=>response.sendFile('src/api/jarvis-package-tools.js',{root:platform}));
 app.use('/shared/ui',express.static(resolve(platform,'src/shared/ui')));
 app.use('/cockpit/css/themes',express.static(resolve(platform,'src/pages/cockpit/css/themes')));
 mountWindow(app,{platform,kernel});
 return kernel;
}

/**
 * @description A suite's own stand-in kernel for the one chat window, and the fixture extend that mounts it.
 * @param {{answer?:function(object):(string|object)}} [options] The stand-in's answer to a turn (windowKernel).
 * @returns {{kernel:object,extend:function(object):object}} The stand-in and the extend for fixture({extend}).
 */
export function sharedEditor(options){
 const kernel=windowKernel(options);
 return{kernel,extend:app=>mountSharedEditor(app,kernel)};
}
