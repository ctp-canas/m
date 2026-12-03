import {institutionalPdf,pdfHeadingWeight,pdfText} from './institutional-pdf';
import {PDF_FONT,PDF_FONT_SIZE,reportCanvasFont} from './pdf-fonts';
import {paintChart} from './custom-chart';
import type {AnalysisResult,ChartType} from './custom-statistics';

export async function statisticsPdf(result:AnalysisResult,year:number,institution:string,format:ChartType,includeTable:boolean,includeChart:boolean){
  const {doc,w,h,width,margin,top,bottom,finish}=await institutionalPdf({
    title:result.title,year,institution,detail:`${result.scope.replace(`Curso ${year} · `,'')} · ${result.summary}`,
  });
  if(includeTable){
    const {default:autoTable}=await import('jspdf-autotable');
    const body=[...result.table,...(result.total?[result.total]:[])].map(row=>row.map(value=>typeof value==='number'?value.toLocaleString('es-CR',{maximumFractionDigits:2}):value));
    autoTable(doc,{
      head:[result.headers],body,
      startY:top,margin:{top,bottom:h-bottom,left:margin,right:margin},
      styles:{font:PDF_FONT,fontStyle:'normal',fontSize:PDF_FONT_SIZE,cellPadding:5,overflow:'linebreak'},
      headStyles:{fontStyle:pdfHeadingWeight(doc),fillColor:[8,115,111]},showHead:'everyPage',rowPageBreak:'avoid',
      horizontalPageBreak:true,horizontalPageBreakRepeat:0,
    });
  }
  if(includeChart){
    const font=await reportCanvasFont();
    const chunk=format==='pie'||format==='donut'||format==='histogram'?result.matrix.length:format==='grouped'?Math.max(1,Math.floor(10/Math.max(1,result.series.length))):8;
    for(let start=0;start<result.matrix.length;start+=chunk){
      if(includeTable||start>0)doc.addPage();
      const subset=result.matrix.slice(start,start+chunk);
      let canvas=paintChart(result,format,font,subset);
      const scale=Math.min(width/canvas.width,(bottom-top-30)/canvas.height);
      // Account for image scaling so chart labels also print at exactly 12 pt.
      canvas=paintChart(result,format,font,subset,false,PDF_FONT_SIZE/scale);
      pdfText(doc,true);doc.text('Representación gráfica',margin,top+PDF_FONT_SIZE);
      doc.addImage(canvas.toDataURL('image/png'),'PNG',(w-canvas.width*scale)/2,top+30,canvas.width*scale,canvas.height*scale);
    }
  }
  return finish();
}
