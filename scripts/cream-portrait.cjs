// Private MVW cream proof. Input is a seller original and its reviewed keep-mask.
// Run: node scripts/cream-portrait.cjs original.jpg mask.png proof.png x y width
const fs = require('node:fs/promises');
const crypto = require('node:crypto');
const sharp = require('sharp');
const { estimateSourceLight } = require('../server/studio-source-light.cjs');
const { sourceEdges } = require('../server/studio-source-edge.cjs');

const linear = Float64Array.from({length:256},(_,i)=>{
  const s=i/255;
  return s<=.04045?s/12.92:((s+.055)/1.055)**2.4;
});
const encode = v => Math.max(0, Math.min(255, Math.round(255*(v<=.0031308?12.92*v:1.055*v**(1/2.4)-.055))));
const luminance = (r,g,b) => .2126*r+.7152*g+.0722*b;
const cream = [237,232,222].map(c=>linear[c]);
const headroom = .99/cream[0]-1;
const paperGain = g => g<=1 ? Math.max(0,g) : 1-headroom*Math.expm1(-(g-1)/headroom);
const gradientContrast=1.44;
// Stretch only the broad cream field in exposure stops about its existing
// midpoint. The original contact shadow is measured before this adjustment.
const contrastOf = field => paperGain(field)**(gradientContrast-1);
const limitCream = gain => Math.min(.995/cream[0],gain);
const hash = data=>crypto.createHash('sha256').update(data).digest('hex');

async function renderCream({source,mask,hero,frame,full,mapPath,diagnosticsPath}) {
  const [imageFile,maskFile]=await Promise.all([fs.readFile(source),fs.readFile(mask)]);
  const [{data:original,info},{data:keep,info:maskInfo}]=await Promise.all([
    sharp(imageFile).rotate().removeAlpha().toColourspace('srgb').raw().toBuffer({resolveWithObject:true}),
    sharp(maskFile).flatten({background:'#000'}).greyscale().raw().toBuffer({resolveWithObject:true}),
  ]);
  const {width,height}=info;
  if(maskInfo.width!==width || maskInfo.height!==height)throw Error('The protection mask must match the original image.');
  const f=frame??{left:0,top:0,width,height};
  if(![f.left,f.top,f.width,f.height].every(Number.isSafeInteger) || f.top<0 || f.top+f.height>height ||
     f.width<=0 || f.height<=0 || f.width>width*2 || f.left>=width || f.left+f.width<=0)
    throw Error('Invalid source frame. Only bare paper can extend sideways.');
  const light=estimateSourceLight(original,keep,width,height);
  if(light.diagnostics.status==='insufficient')
    throw Error('There is too little exposed background to establish a reliable light map. Keep the source for review.');

  // Estimate the original background colour at soft product edges using only
  // exposed paper. Metal, patina and lettering cannot contribute to the samples.
  const exterior=Buffer.alloc(keep.length);
  const weighted=[Buffer.alloc(keep.length),Buffer.alloc(keep.length),Buffer.alloc(keep.length)];
  for(let i=0;i<keep.length;i++){
    if(keep[i]!==0)continue;
    exterior[i]=255;
    for(let c=0;c<3;c++)weighted[c][i]=original[3*i+c];
  }
  const blur=(data,radius)=>sharp(data,{raw:{width,height,channels:1}}).blur(radius).greyscale().raw().toBuffer();
  const localRadius=Math.max(1.3,Math.min(4,Math.min(width,height)/330));
  const edgeRadius=Math.max(2,Math.min(4,Math.min(width,height)/380));
  const [guide,support,near,...surround]=await Promise.all([
    blur(keep,edgeRadius),
    blur(exterior,localRadius),blur(keep,Math.max(3,Math.min(65,Math.min(width,height)*.043))),
    ...weighted.map(buf=>blur(buf,localRadius)),
  ]);
  const edgeAt=sourceEdges(original,keep,guide,width,height,edgeRadius,linear);
  const output=Buffer.from(original);
  let protectedInFull=0, edgeSamples=0;
  for(let y=0;y<height;y++){
    for(let x=0;x<width;x++){
      const i=y*width+x, k=i*3, alpha=keep[i]/255;
      if(alpha===1){protectedInFull++;continue;}
      const field=light.at(x,y);
      const expected=light.anchor*field;
      const base=[];
      for(let c=0;c<3;c++){
        const sampled=support[i]>=24? Math.min(255,Math.round(surround[c][i]*255/support[i])) : null;
        base[c]=sampled===null ? expected : linear[sampled];
      }
      const measured=luminance(...base);
      // Separate broad lighting from the darker contact shadow at the watch.
      // A proximity mask varies the amount of observed fine detail to retain.
      // Flat paper therefore stays flat, including next to an isolated product.
      const ratio=Math.max(.018,Math.min(3,measured/Math.max(.001,expected)));
      const proximity=Math.min(1,3.6*Math.sqrt(near[i]/255));
      const strength=ratio<1 ? .20+.80*proximity : .10+.70*proximity;
      const boost=contrastOf(field);
      const gain=limitCream(paperGain(field*ratio**strength)*boost);
      const edge=edgeAt(x,y);
      let edgeGain=0;
      if(edge){
        edgeSamples++;
        const edgeRatio=Math.max(.018,Math.min(3,luminance(...edge.bg)/Math.max(.001,expected)));
        edgeGain=limitCream(paperGain(field*edgeRatio**(edgeRatio<1 ? .20+.80*proximity : .10+.70*proximity))*boost);
      }
      for(let c=0;c<3;c++){
        const newPaper=cream[c]*gain;
        let value=alpha===0 ? newPaper : linear[original[k+c]]+(1-alpha)*(newPaper-base[c]);
        if(edge){
          // Change only the paper's contribution to each recorded edge pixel.
          // Retain the original optical softness, edge texture and reflections.
          const corrected=linear[original[k+c]]+(1-edge.alpha)*(cream[c]*edgeGain-edge.bg[c]);
          value+=edge.weight*(corrected-value);
        }
        output[k+c]=encode(value);
      }
    }
  }

  const cropped=Buffer.alloc(f.width*f.height*3);
  const diagram=mapPath?Buffer.alloc(cropped.length):null;
  for(let y=0;y<f.height;y++)for(let x=0;x<f.width;x++){
    const sx=x+f.left, sy=y+f.top, edge=Math.max(0,Math.min(width-1,sx));
    const i=sy*width+edge, dst=(y*f.width+x)*3;
    if(sx!==edge && keep[i]!==0)throw Error('Cannot extend a cropped watch edge.');
    const extension=Math.min(1,Math.abs(sx-edge)/Math.max(25,width*.12));
    const broad=diagram||extension ? limitCream(paperGain(light.at(sx,sy))**gradientContrast) : 1;
    for(let c=0;c<3;c++){
      cropped[dst+c]=extension?encode(linear[output[i*3+c]]*(1-extension)+cream[c]*broad*extension):output[i*3+c];
      if(diagram)diagram[dst+c]=encode(cream[c]*broad);
    }
  }
  const raw={width:f.width,height:f.height,channels:3};
  const png=await sharp(cropped,{raw}).png().toBuffer();
  const decoded=await sharp(png).removeAlpha().raw().toBuffer();
  let protectedInCrop=0;
  for(let y=0;y<f.height;y++)for(let x=0;x<f.width;x++){
    const sx=x+f.left;
    if(sx<0||sx>=width)continue;
    const i=(y+f.top)*width+sx;
    if(keep[i]!==255)continue;
    protectedInCrop++;
    const k=3*(y*f.width+x);
    if(decoded[k]!==original[3*i]||decoded[k+1]!==original[3*i+1]||decoded[k+2]!==original[3*i+2])
      throw Error('Protected watch detail changed in the rendered PNG.');
  }
  if(!protectedInCrop)throw Error('The crop has no protected product pixels.');
  const report={lighting:light.diagnostics,anchor:light.anchor,protectedInCrop,protectedInFull,changedCore:0,
    edgeTreatment:'source-colour-matting',edgeSamples,gradientContrast,
    sourceSha256:hash(imageFile),maskSha256:hash(maskFile),outputSha256:hash(png),frame:f};
  await fs.writeFile(hero,png);
  if(full)await sharp(output,{raw:{width,height,channels:3}}).png().toFile(full);
  if(mapPath)await sharp(diagram,{raw}).resize({width:550,withoutEnlargement:true}).jpeg({quality:94}).toFile(mapPath);
  if(diagnosticsPath)await fs.writeFile(diagnosticsPath,JSON.stringify(report,null,2));
  return report;
}
module.exports=renderCream;
if(require.main===module){
  const [source,mask,hero,x,y,wide]=process.argv.slice(2);
  if(!source||!mask||!hero)throw Error('Pass original, protection mask, output PNG and optional source crop x y width.');
  const width=Number(wide);
  const frame=wide===undefined?undefined:{left:Number(x),top:Number(y),width,height:width*5/4};
  renderCream({source,mask,hero,frame,diagnosticsPath:hero+'.json'}).then(r=>console.log(r.lighting)).catch(e=>{
    console.error(e.message);process.exitCode=1;
  });
}
