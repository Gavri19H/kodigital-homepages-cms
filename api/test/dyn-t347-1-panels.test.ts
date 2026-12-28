import { Checks, piece } from "./helpers/dyn-t347-page";
import { allPairs, list, writers } from "./helpers/dyn-t347-values";
import { addon, fits, inside, labelsRow, loop, menu, pictures, pictureRow, plus, progress, size, toolbar, units, yesNo } from "./helpers/dyn-t347-panels";
import { marks, resize } from "./helpers/dyn-t347-canvas";

for(const width of [390,1280]){
  for(let start=0;start<writers.length;start+=4){
    const hosts=writers.slice(start,start+4);
    piece(1+start/4,width,hosts,row=>{
      for(const part of hosts)row(1,part,"+ Value beside Format inserts into its box",allPairs);
    });
  }
  piece(5,width,["choice","yes-no","number","addon-offer"],row=>{
    row(9,"choice","Advanced whole on open",fits);
    row(2,"choice","Style More one Question label",labelsRow);
    row(18,"choice","answer Delete red",toolbar);
    row(3,"yes-no","Saved as plain Yes / No",yesNo);
    row(9,"number","Advanced whole on open",fits);
    for(const key of ["kg_lbs","cm_ftin","custom",""])row(4,"number","save and reload "+(key||"None"),v=>units(v,key));
    for(const name of ["One of several","This add-on"])row(5,"addon-offer","save and reload "+name,v=>addon(v,name));
  });
  piece(6,width,["card","sticky","picture-answers","in-page-progress","text","choice"],row=>{
    for(const part of ["card","sticky"])row(6,part,"Inside settings and Add part",inside);
    row(7,"picture-answers","replace and keep thumbnail",pictures);
    row(8,"in-page-progress","rename step on canvas and reload",progress);
    row(10,"text","groups and search examples",v=>list(v));
    row(60,"text","all value groups open",v=>list(v,true),true);
  });
  piece(7,width,["number","tick-box","in-page-progress","card","loading-steps","addon-offer","choice","text"],row=>{
    for(const part of ["number","tick-box","in-page-progress","card","loading-steps","addon-offer","text"]){
      const i=part==="text"?13:["number","tick-box"].includes(part)?11:12;
      row(i,part,"picked name frame and handles clear",async v=>{const c=new Checks();await marks(v,c);c.end()});
      if(["number","in-page-progress"].includes(part))row(i,part,"drag height and reload",resize);
    }
  });
  piece(8,width,["picture","section","text"],row=>{
    row(14,"picture","one row beside picture",pictureRow);
    row(17,"text","T304 today one Size with unit",size);
    row(19,"section","section ⋯ menu design",v=>menu(v));
    row(61,"section","whole section menu",v=>menu(v,true),true);
    row(15,"section","white + creates Activity and Vertical",plus,true);
  });
  const animated=["text","car","contact","picture","number"];
  piece(9,width,animated,row=>{
    let form:string|undefined;
    for(const part of animated)row(16,part,"same Loop form and Pulse kept",async v=>{
      const shape=await loop(v);
      form??=shape;
      if(shape!==form)throw Error("Loop saw "+shape+" expected "+form);
    });
  });
}
