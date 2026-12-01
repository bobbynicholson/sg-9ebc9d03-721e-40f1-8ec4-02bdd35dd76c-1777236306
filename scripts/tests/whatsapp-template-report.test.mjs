import test from 'node:test';
import assert from 'node:assert/strict';
import {loadTemplateReport} from '../../src/lib/whatsapp/templateReport.ts';

function database(pages, rpcError={code:'PGRST202'}) {
 const calls=[];let index=0;
 return {calls,rpc:async()=>({data:rpcError?null:[{template_name:'existing',sent:3}],error:rpcError}),from(table){
  const call={table,filters:[],orders:[]};calls.push(call);
  const query={select(value){call.select=value;return this},eq(...args){call.filters.push(['eq',...args]);return this},gte(...args){call.filters.push(['gte',...args]);return this},order(...args){call.orders.push(args);return this},limit(n){call.limit=n;return this},or(value){call.cursor=value;return this},then(resolve,reject){return Promise.resolve(pages[index++]||{data:[],error:null}).then(resolve,reject)}};
  return query;
 }};
}
test('uses the installed RPC without scanning messages',async()=>{
 const db=database([],null);const r=await loadTemplateReport(db,'tenant','since');assert.equal(r.data[0].sent,3);assert.equal(db.calls.length,0);
});
test('empty outbound history is an available empty report',async()=>{
 const db=database([{data:[],error:null}]);assert.deepEqual(await loadTemplateReport(db,'tenant','since'),{data:[],error:null});
 assert.deepEqual(db.calls[0].filters,[['eq','company_id','tenant'],['gte','created_at','since']]);
});
test('aggregates cumulative delivery stages and every keyset page',async()=>{
 const first=Array.from({length:500},(_,i)=>({id:String(1000-i),created_at:'2026-11-30T00:00:00Z',template_name:'quote',status:i%2?'read':'delivered'}));
 const db=database([{data:first,error:null},{data:[{id:'1',created_at:'2026-11-29T00:00:00Z',template_name:null,status:'failed'},{id:'2',created_at:'2026-11-29T00:00:00Z',template_name:'quote',status:'pending'}],error:null}]);
 const r=await loadTemplateReport(db,'tenant','since');assert.equal(r.error,null);assert.deepEqual(r.data,[{template_name:'quote',sent:500,delivered:500,read_count:250,failed:0},{template_name:null,sent:0,delivered:0,read_count:0,failed:1}]);
 assert.equal(db.calls[1].cursor,'created_at.lt.2026-11-30T00:00:00Z,and(created_at.eq.2026-11-30T00:00:00Z,id.lt.501)');
});
test('preserves non-migration errors and does not return partial reports',async()=>{
 const denied=database([],{code:'42501'});assert.equal((await loadTemplateReport(denied,'tenant','since')).error.code,'42501');assert.equal(denied.calls.length,0);
 const broken=database([{data:null,error:{code:'network'}}]);assert.deepEqual(await loadTemplateReport(broken,'tenant','since'),{data:null,error:{code:'network'}});
});
