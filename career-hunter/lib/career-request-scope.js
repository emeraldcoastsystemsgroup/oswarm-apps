'use strict';
const {AsyncLocalStorage}=require('node:async_hooks');
const scope=new AsyncLocalStorage();
/** @description Run one request's handler inside its own scope. @template T @param {() => T} work @returns {T} */
const inRequest=work=>scope.run({started:false,kept:false},work);
/** @description Note that this request asked the kernel for a run's ticket or asked the computer to start work (acknowledged or perhaps queued). */
function noteStarted(){const now=scope.getStore();if(now)now.started=true;}
/** @description Note that this request started a background run the kernel keeps alive. */
function noteKept(){const now=scope.getStore();if(now)now.kept=true;}
/** @description Whether this request may start a background run: not once it made a ticket or asked the computer to start work. @returns {boolean} */
const mayKeepAlive=()=>!scope.getStore()?.started;
/** @description Whether this request may ask the computer to start work: not once it kept a background run alive. @returns {boolean} */
const mayStart=()=>!scope.getStore()?.kept;
module.exports={inRequest,noteStarted,noteKept,mayKeepAlive,mayStart};
