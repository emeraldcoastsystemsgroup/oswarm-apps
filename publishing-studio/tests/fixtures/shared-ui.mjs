import {resolve} from 'node:path';
import {requireRuntime} from './runtime.mjs';
const express=requireRuntime('express');
const platform=resolve(process.env.OSHAL_PLATFORM_ROOT || resolve(import.meta.dirname,'../../../../oshal-kernel/platform'));

/** The native alias serves the existing presenter; it is not a file under src/shared/ui. */
export function mountSharedEditor(app){
 app.get('/shared/ui/js/package-tool-cards.js',(_request,response)=>response.sendFile('src/api/jarvis-package-tools.js',{root:platform}));
 app.use('/shared/ui',express.static(resolve(platform,'src/shared/ui')));
 app.use('/cockpit/css/themes',express.static(resolve(platform,'src/pages/cockpit/css/themes')));
}
