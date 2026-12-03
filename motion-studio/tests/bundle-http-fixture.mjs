/** CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Expose real native runner replies to owned browser fixtures without replacing application routes, SQL or original-principal intents.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | Serve the real shared document handoff module for prepared downloads opened in a separate page.
 * 3 | maintainer@emeraldcoastsystemsgroup.com | Allow the detached render case to load the real shared editor and open its Export sheet.
 */
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {startNativeSqlFixture} from './native-sql-fixture.mjs';

const editorAssets = [
 '/shared/ui/css/editor-foundation.css', '/shared/ui/css/surface-themes.css',
 '/shared/ui/js/editor-foundation.js', '/shared/ui/js/editor-phone.js', '/shared/ui/js/editor-properties.js',
 '/shared/ui/js/editor-assistant.js', '/shared/ui/js/editor-assistant-threads.js', '/shared/ui/js/jarvis-chat-frame.js',
 '/shared/ui/js/surface-theme.js',
];

export async function startBundleHttpFixture({ foundation = false } = {}){
 const platform=process.env.OSHAL_PLATFORM_ROOT||resolve(import.meta.dirname,'../../../oshal-kernel/platform');
 const sharedPaths = ['/shared/ui/js/document-handoff.js', ...(foundation ? editorAssets : [])];
 const shared = new Map(await Promise.all(sharedPaths.map(async path => [path, await readFile(resolve(platform, 'src' + path))])));
 const native=await startNativeSqlFixture(),requests=[],prefix='/api/motion-studio';
 const server=createServer(async(req,res)=>{
  try{
   const url=new URL(req.url,'http://fixture.invalid');
   if (req.method === 'GET' && shared.has(url.pathname)) {
    const type = url.pathname.endsWith('.css') ? 'text/css' : 'text/javascript';
    res.writeHead(200, {'Content-Type': type + '; charset=utf-8', 'Cache-Control': 'no-store'});
    res.end(shared.get(url.pathname));
    return;
   }
   if(!url.pathname.startsWith(prefix+'/')){res.writeHead(404);res.end();return;}
   const pieces=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>10*1024*1024+65536)throw new Error('fixture_input_bound');pieces.push(chunk);}
   const bytes=Buffer.concat(pieces),type=req.headers['content-type']||'',binary=!!bytes.length&&!type.startsWith('application/json');
   let body=bytes.length?binary?bytes.toString('base64'):JSON.parse(bytes.toString('utf8')):{};
   const path=url.pathname.slice(prefix.length),actor=req.headers['x-fixture-user']||'alice';requests.push({method:req.method,path,actor,bytes:size});
   // Named assignments and source admission are controlled seams; SDK/SQL/HTTP codecs and
   // original auth.caller are genuine. This proxy is not installed hosted acceptance.
   const result=await native.call(path,{actor,method:req.method,body,headers:req.headers,bodyEncoding:binary?'base64':'json'});
   res.statusCode=result.status;res.setHeader('Cache-Control','private, no-store');res.setHeader('Content-Type',result.representation?.content_type||'application/json');
   if(result.representation?.encoding==='base64')res.end(Buffer.from(result.body,'base64'));
   else if(typeof result.body==='string')res.end(result.body);
   else res.end(result.rawBody||JSON.stringify(result.body));
  }catch(error){if(!res.headersSent){res.statusCode=503;res.setHeader('Content-Type','application/json');res.end(JSON.stringify({error:error.message}));}}
 });
 await new Promise(done=>server.listen(0,'127.0.0.1',done));
 return {native,requests,origin:'http://127.0.0.1:'+server.address().port,async close(){server.closeAllConnections();await new Promise(done=>server.close(done));await native.close();}};
}
