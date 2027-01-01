// Deliberately no generated product facts. Higher priority items stay until handled.
const topics=[
  [/未成年|小学生|初中生|高中生|未满十八|未满18/,5,'年龄风险','停止推销，提示未成年人不能购买酒类商品。'],
  [/漏[酒液]|破损|碎了|投诉|假货|喝.*不舒服|售后|退款|退货/,5,'售后转人工','请您从订单页联系店铺客服，我们会核实处理。请勿在公屏发送电话和订单号。'],
  [/不上头|伤肝|养生|治病|降压|解压|助眠|失眠|缓解焦虑|开车|酒驾|不醉|多喝|干杯/,5,'话术风险','暂停这句推介。不要作健康、解压或酒量承诺，不劝酒。请回到商品规格。'],
  [/周[一二三四五六日天]|到货|几天|发货|包邮|配送|物流|送到|赶得上|到得了/,3,'确认配送','您需要哪天到货？请通过店铺客服确认收货区县和数量，我让同事核对仓库与配送时效。'],
  [/婚宴|宴席|婚礼|团购|批量|公司采购|订.*箱|整箱|批发|办酒/,3,'采购咨询','请问大概需要多少箱，哪天用？具体库存和批量方案请店铺客服核实。'],
  [/钱|价|优惠|券|便宜|折扣|活动|福利|赠品|买一送|下单|怎么买|链接/,2,'本场权益','先确认您选的规格，再看商品页上的本场优惠。请核准当前价格、券门槛和赠品有效期。'],
  [/袋|包装|礼盒|送礼|几瓶|几盒|几支|几件/,2,'包装展示','请场控核对当前链接的包装清单。主播把瓶、盒、袋放在一起展示，逐件说明。'],
  [/真假|真酒|正品|防伪|授权|保真/,2,'查验来源','展示当前商品的真实查验方式，请观众按品牌官方渠道核验。不要口头承诺未核实的授权。'],
  [/多少度|度数|香型|产地|年份|口感|容量|毫升|区别/,2,'商品信息','请把酒标和商品链接同框，对照当前规格解释；没有标注的信息先请场控核实。'],
  [/[?？]|怎么|可以|有没有|能不能|吗$|呢$/,1,'待确认','先复述观众的问题，确认对应的商品或订单，再请场控核实后回答。']
]
function matchTopic(text){
  const compact=text.replace(/\s/g,'')
  for(const [re,priority,title,hint] of topics)if(re.test(compact))return {priority,title,hint}
  return {priority:0,title:'普通互动',hint:'可以回应观众的参与，再回到当前商品的介绍。'}
}
function cleanLine(line){
  return line.trim().replace(/^.{1,28}?[：:]\s*/,'').replace(/\d{7,}/g,'[已隐藏]').trim()
}
function signature(line){
  return line.replace(/[\s，,。.!！?？:：~～]/gu,'').toLowerCase() || line
}

// OCR sees the whole chat column including wrapped system notices and arrival badges.
function visibleComments(lines){
  const rows=[]
  let notice=false
  for(const raw of lines){
    const line=raw.trim(), compact=line.replace(/\s/g,'')
    if(!compact)continue
    const hasAuthor=/^.{1,26}?[：:]/u.test(compact)
    if(hasAuthor)notice=false
    if(!hasAuthor&&/欢迎来到直播间|抖音严禁|严禁未成年|未成年人直播|未成年.*礼物消费|严禁违法|违法违规|低俗色情|吸烟酗酒|理性消费|直播中以不当|如主播在直播|诱导消费|谨慎辨别|切勿私下|财产损失|网络诈骗|防范诈骗|平台提醒|请勿轻信/.test(compact)){
      notice=true
      continue
    }
    if(!hasAuthor&&(/^(评论|聊天|在线观众|全部评论|说点什么|发射|发送|大家都在问|购物团|粉丝团|直播间|.*先登录.*聊天)$|进入了?直播间$|送出了|点赞了|来了$|加入了粉丝团/.test(compact)))continue
    if(notice)continue
    const last=rows.at(-1)
    if(!hasAuthor && last?.hasAuthor && (/[*＊•]{2}/.test(last.line)||/^[0-9！!，。]/.test(compact)) && !/[?？。！!]$/.test(last.line)){
      last.line+=line
      continue
    }
    rows.push({line,hasAuthor})
  }
  return rows.map(r=>cleanLine(r.line)).filter(text=>text && !/^[*＊•]+$/.test(text))
}
