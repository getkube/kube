import {useEffect,useRef} from 'react';

// Move between the player and the dock with one short gesture. Inside the
// queue or lyrics, leave scrolling and momentum to the platform.
export function usePlayerSnap(enabled:boolean){
  const ref=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    const layout=ref.current;
    if(!layout||!enabled)return;
    const panel=layout.querySelector<HTMLElement>('.np-panel');
    if(!panel)return;
    const compact=matchMedia('(max-width:760px) and (min-height:241px)');
    const dock=()=>panel.getBoundingClientRect().top-layout.getBoundingClientRect().top+
      layout.scrollTop-parseFloat(getComputedStyle(panel).scrollMarginTop);
    const snap=(delta:number,initial:number)=>{
      const end=dock();
      if(end<=0||initial>end+2)return false;
      if(delta>0&&initial<end-2){layout.scrollTop=end;return true}
      if(delta<0&&initial>2){layout.scrollTop=0;return true}
      return false;
    };
    let sum=0,previous=0,direction=0;
    function wheel(e:WheelEvent){
      if(!compact.matches||e.ctrlKey||Math.abs(e.deltaX)>Math.abs(e.deltaY)||!e.cancelable)return;
      const delta=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?layout!.clientHeight:1);
      const dir=Math.sign(delta);
      if(direction!==dir||e.timeStamp-previous>130)sum=0;
      previous=e.timeStamp;direction=dir;
      const y=layout!.scrollTop;
      if(y>dock()+2||(dir>0&&y>=dock()-2)||(dir<0&&y<2))return;
      e.preventDefault();
      sum+=delta;
      if(Math.abs(sum)>=20){snap(sum,y);sum=0}
    }
    let start:{x:number;y:number;scroll:number}|undefined;
    function down(e:TouchEvent){
      start=undefined;
      if(!compact.matches||e.touches.length!==1||(e.target as Element).closest('input,.queue-grip,dialog[open]:not(.now-playing-screen)'))return;
      const t=e.touches[0];
      start={x:t.clientX,y:t.clientY,scroll:layout!.scrollTop};
    }
    function move(e:TouchEvent){
      if(!start||e.touches.length!==1)return;
      const t=e.touches[0],dy=start.y-t.clientY;
      if(Math.abs(t.clientX-start.x)>Math.abs(dy)+6){start=undefined;return}
      if(start.scroll>dock()+2||(dy>0&&start.scroll>=dock()-2)||(dy<0&&start.scroll<2))return;
      if(e.cancelable)e.preventDefault();
      if(Math.abs(dy)>=32){snap(dy,start.scroll);start=undefined}
    }
    const controller=new AbortController();
    const options={signal:controller.signal,passive:false};
    layout.addEventListener('wheel',wheel,options);
    layout.addEventListener('touchstart',down,{...options,passive:true});
    layout.addEventListener('touchmove',move,options);
    return ()=>controller.abort();
  },[enabled]);
  return ref;
}
