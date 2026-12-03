import {test} from 'node:test';
import assert from 'node:assert/strict';
import {collectVisitorEnvironment} from '../assets/visitor-environment.mjs';
import {visitorEnvironmentMarkup} from '../assets/visitor-access.mjs';

const win={screen:{width:960,height:1707},devicePixelRatio:2,matchMedia:()=>({matches:true})};
test('collects supported battery and display state, including empty battery and not charging',async()=>{
 const data=await collectVisitorEnvironment(win,{getBattery:async()=>({level:.81,charging:true})});
 assert.deepEqual(data,{screenWidth:960,screenHeight:1707,pixelRatio:2,darkMode:true,batteryLevel:81,charging:true});
 const empty=await collectVisitorEnvironment(win,{getBattery:async()=>({level:0,charging:false})});
 assert.equal(empty.batteryLevel,0);assert.equal(empty.charging,false);
});
test('unsupported, denied, invalid or stalled battery never blocks display reporting',async()=>{
 for(const nav of [{},{getBattery:async()=>{throw Error('denied')}},{getBattery:async()=>({level:NaN})},{getBattery:()=>new Promise(()=>{})}]){
  const data=await collectVisitorEnvironment(win,nav);
  assert.equal(data.batteryLevel,null);assert.equal(data.charging,null);assert.equal(data.screenWidth,960);
 }
});
test('environment UI labels snapshots, unknown values and safely handles malformed input',()=>{
 const html=visitorEnvironmentMarkup({environment:JSON.stringify({batteryLevel:81,charging:true,screenWidth:960,screenHeight:1707,pixelRatio:2,darkMode:true}),environment_at:Date.now()});
 assert.match(html,/剩 81%，正在充電/);assert.match(html,/960×1707，2 倍像素/);assert.match(html,/系統深色模式 有開/);assert.match(html,/並非即時監看/);
 assert.match(visitorEnvironmentMarkup({environment:'bad'}),/尚未回報/);
 const unknown=visitorEnvironmentMarkup({environment:'{}',environment_at:Date.now()});
 assert.match(unknown,/瀏覽器未提供/);assert.doesNotMatch(unknown,/剩 0%|未開/);
});
