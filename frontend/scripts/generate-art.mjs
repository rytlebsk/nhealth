import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const output = fileURLToPath(new URL('../dist/assets/', import.meta.url));
mkdirSync(output,{recursive:true});
let seed=42;
function random(){seed=(seed*16807)%2147483647;return(seed-1)/2147483646;}
const line=(x1,y1,x2,y2,width=1,color='#333')=>`<path d="M${x1} ${y1}L${x2} ${y2}" fill="none" stroke="${color}" stroke-width="${width}"/>`;
function building(x,y,w,h,shade='#e6e7e7'){
  let shape=`<path d="M${x} ${y+h}V${y}h${w}v${h}" fill="${shade}" stroke="#34383a" stroke-width="1.2"/><path d="M${x} ${y}l12-8h${w}l-12 8m${w} 0 12-8v${h}" fill="#c1c5c6" stroke="#45494a" stroke-width=".8"/>`;
  for(let wy=y+10;wy<y+h-6;wy+=15)for(let wx=x+7;wx<x+w-6;wx+=12)shape+=`<rect x="${wx}" y="${wy}" width="5" height="8" fill="${random()>.35?'#686e70':'#b3b8b9'}"/>`;
  shape+=line(x-2,y+3,x+w,y+3,.7);
  for(let i=0;i<10;i++){let sy=y+random()*h;shape+=line(x,sy,x+w,sy,.4,'#8b9091');}
  return shape;
}
function city(){
 let s='<rect width="660" height="475" fill="#e7e9e9"/><path d="M0 112Q120 40 220 83T440 45T660 90V0H0" fill="#f8f8f5"/><path d="M0 160Q160 100 250 150T500 100T660 130" stroke="#b4b9ba" stroke-width=".6" fill="none"/>';
 for(let x=-10;x<670;x+=30+random()*15){let h=45+random()*115;s+=building(x,250-h,28+random()*28,h,'#d5d9da');}
 s+='<path d="M0 290 660 230V475H0" fill="#c5cacc"/><path d="M0 410 660 270M0 460 660 285M70 475 660 300M300 475 660 320M500 475 660 345" stroke="#747c7e" stroke-width="1"/>';
 s+=building(-25,106,87,270,'#c6cbcc');s+=building(46,174,55,185,'#e4e6e6');s+=building(97,202,47,130,'#d8dcdd');
 s+=building(540,108,85,238,'#bdc3c5');s+=building(608,73,78,300,'#dce0e0');
 s+='<path d="M87 475 472 293 663 311 308 475Z" fill="#747c80" stroke="#292e30" stroke-width="2"/><path d="M113 475 480 299M157 475 495 300M263 475 538 305M310 475 551 307" stroke="#dce0df" stroke-width="3"/>';
 for(let i=0;i<28;i++){let y=315+i*i*.22;let x=455-(y-315)*2.1;s+=line(x,y,565-(y-315)*1.15,y+13,2,'#30383b');}
 s+='<path d="m240 475 305-164 115 5v20L294 475" fill="#9ba1a2" stroke="#41484a" stroke-width="2"/><path d="M527 332v87h19v-94M403 399v76h24v-89" fill="#727a7c" stroke="#343c3e" stroke-width="2"/>';
 // A commuter train recedes into the vanishing point.
 s+='<path d="M186 327 410 231 491 243 345 399Z" fill="#f8f8f4" stroke="#242b2e" stroke-width="2.4"/><path d="M186 327v85l159 31V335Z" fill="#dce1e2" stroke="#20282b" stroke-width="2.6"/><path d="m345 335 146-92v67L345 443Z" fill="#aab3b6" stroke="#20282b" stroke-width="2.3"/><path d="M198 342 329 350v47l-131-20Z" fill="#3d494e" stroke="#1d282d" stroke-width="2"/><path d="m210 345 48 3-32 34-24-4ZM278 351l38 4-25 36-33-5Z" fill="#8d9da3"/><path d="m197 397 132 18v13l-132-21Z" fill="#667d84"/><path d="m352 393 132-108v10L352 405Z" fill="#4f6870"/>';
 for(let i=0;i<6;i++){let x=354+i*21,y=337-i*13.7;s+=`<path d="m${x} ${y} 15-10v32l-15 12Z" fill="#34454c" stroke="#202b2e" stroke-width="1"/><path d="m${x+2} ${y+3} 9-6-7 23Z" fill="#81949d"/>`;}
 s+='<rect x="241" y="329" width="55" height="13" rx="1" fill="#252e32"/><text x="268" y="339" fill="#e2e5dc" text-anchor="middle" font-size="8" font-family="sans-serif">回 送</text><path d="m220 409 16 2m67 10 16 2" stroke="#fafaf2" stroke-width="5"/><path d="m215 419 0 13 89 16v-13M250 438v15l32 5v-15" fill="#323c40" stroke="#242a2d" stroke-width="2"/><path d="m256 299 28-26 45 5-20 27m-28-20 53 6" fill="none" stroke="#252d30" stroke-width="2.5"/>';
 // Power lines, poles, railings and rainfall create an ink-drawn cityscape.
 for(let i=0;i<3;i++){let x=118+i*176,y=154+i*35;s+=`<path d="M${x} ${y}v${280-i*70}m-29-${255-i*70}h85m-54-16v27" fill="none" stroke="#323a3e" stroke-width="3"/>`;}
 s+='<path d="M0 106Q260 226 660 215M0 122Q260 238 660 228M0 171Q240 257 660 254M0 35 660 226M0 57 660 235" fill="none" stroke="#303a40" stroke-width="1.3"/>';
 for(let i=0;i<145;i++){let x=random()*660,y=random()*475;s+=line(x,y,x-5-random()*7,y+12+random()*20,.6,'#ffffff');}
 for(let i=0;i<65;i++){let x=random()*660,y=random()*475;s+=line(x,y,x-3,y+10,.45,'#78878d');}
 return s;
}
function person(x,y,scale=1){return `<g transform="translate(${x} ${y}) scale(${scale})"><path d="M-19 74-24 124-13 162h16l-5-42 14-41m-3 42 12 41h14L14 106" fill="#252c30" stroke="#141b20" stroke-width="2"/><path d="m-15 160-10 9h27v-10m20 1 2 9h23l-11-9" fill="#131b21"/><path d="M-15 12q-24 13-25 64l36 15 33-11-7-52-17-16Z" fill="#dfe3e4" stroke="#252d33" stroke-width="2"/><path d="m-13 21-13 45 19 7 9-12 8 9 15-7M-7 15l4 55M-31 70l24 4m-1 9 33-5" fill="none" stroke="#6d7880" stroke-width="1.4"/><path d="M-14-10q-8 18 1 28l17 2 9-19-4-14Z" fill="#f5f4ef" stroke="#293038" stroke-width="1.5"/><path d="m-17 2-7-10 6-15 13-6 16 8 7 14-10 13-3-15-5 6-4-7-8 11Z" fill="#202b33"/><path d="M-17 29q-18 18-11 44l-14 2-8-34 17-25" fill="#5c6a73" stroke="#242f36" stroke-width="2"/><path d="m12 40 22 4 9-14 7 4-10 25-25-5" fill="#dfe3e4" stroke="#29343b" stroke-width="2"/></g>`;}
function station(){let s='<rect width="298" height="281" fill="#d5dadd"/><path d="M0 183 298 165v116H0" fill="#e8eae9"/><path d="M0 240 298 201M0 264 298 211" stroke="#707c84" stroke-width="2"/>';for(let i=0;i<13;i++)s+=line(i*28,281,i*28+90,181,.6,'#9ea7ab');s+='<path d="M0 10 298 60v25L0 43ZM29 42h12v162H29M271 81h8v106h-8" fill="#343e46"/><path d="M0 47 298 92" stroke="#9da6ab" stroke-width="4"/><path d="M54 76h82v34H54" fill="#f3f3ee" stroke="#3a444b" stroke-width="2"/><text x="95" y="99" text-anchor="middle" font-family="serif" font-size="17" fill="#343c45">雨見町</text>';s+=person(183,105,.85);s+='<path d="M122 88q53-73 119 0-16-10-28 0-20-11-32 0-15-11-30 0-17-11-29 0Z" fill="#313e49" stroke="#202d36" stroke-width="2"/><path d="M180 37v100q0 12 10 6M180 39q-21 13-29 49M180 39q23 18 32 49" fill="none" stroke="#71818b" stroke-width="1.3"/>';for(let i=0;i<50;i++){let x=random()*298,y=50+random()*180;s+=line(x,y,x-4,y+13,.65,'#fafafa');}return s;}
function closeup(){return `<rect width="342" height="281" fill="#eef0ef"/><path d="M0 0h165L91 281H0Z" fill="#3b454e"/><path d="M8 0h18L6 281H0m52-281h22L28 281H15" fill="#aeb7bc"/><path d="M154 0h12L97 281H84" fill="#84929a"/><path d="M0 207 342 102v11L0 226" fill="#a9b4b9"/><path d="M0 261 342 151M0 279 342 167" stroke="#5e6e78" stroke-width="2"/><path d="M234 0q-4 62-23 117l-26 67 39 15 43-88 32-81" fill="#ced5d8" stroke="#293740" stroke-width="2"/><path d="m301 0-10 110-13 62 43 12L342 79V0" fill="#e7e9e9" stroke="#35434c" stroke-width="2"/><path d="m190 178-26 22-35 4q-22 22 12 29l79-17 8-22Z" fill="#293a46" stroke="#172c38" stroke-width="3"/><path d="m279 169-17 30-30 10q-16 22 14 21l76-16v-33Z" fill="#293a46" stroke="#172c38" stroke-width="3"/><path d="m135 225 79-17m24 15 78-17M181 198l24 5m-35 1 21 5m84-9 22 3" fill="none" stroke="#c5ced1" stroke-width="1.5"/><ellipse cx="188" cy="247" rx="54" ry="6" fill="none" stroke="#a0adb4" stroke-width="1"/><ellipse cx="188" cy="247" rx="75" ry="12" fill="none" stroke="#b5bfc4" stroke-width=".7"/><path d="M262 244q38 8 71-4M35 245l48-15" fill="none" stroke="#a6b3ba"/><ellipse cx="280" cy="60" rx="42" ry="48" fill="#fff" stroke="#313a41" stroke-width="1.5"/><text x="280" y="47" text-anchor="middle" font-size="13" font-family="serif" fill="#313a41"><tspan x="280">最後一班</tspan><tspan x="280" dy="22">也走了啊。</tspan></text>`;}
const defs='<defs><pattern id="dots" width="4" height="4" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r=".45" fill="#1b2830" opacity=".16"/></pattern><clipPath id="top"><rect width="660" height="475"/></clipPath><clipPath id="left"><rect width="298" height="281"/></clipPath><clipPath id="right"><rect width="342" height="281"/></clipPath></defs>';
const start=`<svg xmlns="http://www.w3.org/2000/svg" width="720" height="880" viewBox="0 0 720 880">${defs}<rect width="720" height="880" fill="#fffefa"/>`;
const dialogues=['那天的雨，彷彿不會停。','我以為，這裡只剩下我。','「要上車嗎？」','這不是回家的路。','城市在身後，安靜地消失了。','原來，車票上一直有答案。','有些告別，是為了再次相遇。','等雨停了，就出發吧。'];
for(let page=1;page<=8;page++){
 seed=42+page;
 let cityArt=city();
 const words=Array.from(dialogues[page-1]);
 const caption=[words.slice(0,8),words.slice(8)].map((part,i)=>`<text x="${(page%2?587:99)-i*30}" y="53" style="writing-mode:vertical-rl" font-family="serif" letter-spacing="4" font-size="17" fill="#27343c">${part.join('')}</text>`).join('');
 let artwork=start+`<g transform="translate(30 34)" clip-path="url(#top)">${cityArt}<rect width="660" height="475" fill="url(#dots)"/><rect x="${page%2?523:35}" y="28" width="96" height="202" fill="#fffefa" stroke="#303940" stroke-width="1.2"/>${caption}${page===1?'<text x="35" y="438" font-size="15" font-family="serif" fill="#fffefa" letter-spacing="5">六月、雨見町。</text>':''}</g><rect x="30" y="34" width="660" height="475" fill="none" stroke="#202b33" stroke-width="2"/>`;
 const left=page%2 ? station() : closeup();const right=page%2?closeup():station();
 artwork+=`<g transform="translate(30 529)" clip-path="url(#left)">${left}<rect width="298" height="281" fill="url(#dots)"/></g><rect x="30" y="529" width="298" height="281" fill="none" stroke="#202b33" stroke-width="2"/><g transform="translate(348 529)" clip-path="url(#right)">${right}<rect width="342" height="281" fill="url(#dots)"/></g><rect x="348" y="529" width="342" height="281" fill="none" stroke="#202b33" stroke-width="2"/><text x="360" y="850" text-anchor="middle" font-family="serif" font-size="11" fill="#93999c">${page}</text></svg>`;
 writeFileSync(output+`page-${page}.svg`,artwork);
}
seed=42;
writeFileSync(output+'cover.svg', start+`<g transform="translate(30 240) scale(1 1.25)" clip-path="url(#top)">${city()}</g><text x="360" y="132" text-anchor="middle" font-size="76" font-weight="900" font-family="serif" letter-spacing="15" fill="#29363e">雨停之前</text><text x="360" y="185" text-anchor="middle" font-size="16" font-family="serif" letter-spacing="5" fill="#63717a">那班沒有終點的電車</text><text x="360" y="853" text-anchor="middle" font-size="12" font-family="serif" letter-spacing="3" fill="#414e57">青井工作室 ／ 原創示範作品</text></svg>`);
writeFileSync(output+'favicon.svg','<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><rect width="40" height="40" rx="10" fill="#7261c4"/><path d="M8 10h9q4 0 4 4v17q-4-4-13-3Zm13 4q0-4 5-4h6v18q-8-1-11 3" fill="none" stroke="white" stroke-width="2"/></svg>');
console.log('Created 8 original vector demo pages, cover and favicon.');
