const select = s => document.querySelector(s)
const orders = ['宁波','杭州','苏州','上海','南京','北京','深圳','广州','成都'].map((city,i) =>
  ['SO-'+(26121309-i),'2026-12-'+(13-i%3),city,
    [18450,6820,9720,12600,8770,9350,2800,5320,4050][i],'已发货'])
let results,downloadUrl
function query(){
 if(downloadUrl)URL.revokeObjectURL(downloadUrl)
 const area=select('#region').value.trim()
 results=orders.filter((row,i)=>!area||row[2].includes(area)||area==='华东区'&&i<5)
 select('#summary').textContent='查询结果　'+results.length+' 条'
 select('#export').disabled=!results.length
 select('tbody').innerHTML=results.map(row=>'<tr>'+row.map((cell,i)=>
   '<td>'+(i===3?cell.toLocaleString('en-US',{minimumFractionDigits:2}):cell)+'</td>').join('')+'</tr>').join('')
}
select('#search').onclick=query
select('#export').onclick=()=>{
 const csv=['订单编号,业务日期,地区,实收金额,状态',...results.map(row=>row.join(','))].join('\r\n')
 const link=document.createElement('a')
 if(downloadUrl)URL.revokeObjectURL(downloadUrl)
 link.href=downloadUrl=URL.createObjectURL(new Blob(['\ufeff',csv],{type:'text/csv;charset=utf-8'}))
 link.download='销售明细.csv'
 link.textContent='下载 CSV'
 select('#summary').textContent='已生成 '+results.length+' 条订单明细'
 select('#summary').append(link)
}
query()
