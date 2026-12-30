// Lots fictifs, au parc du Mont-Royal : aucun vrai lot ici.
const sq = [[-73.5900,45.5000],[-73.5860,45.5000],[-73.5860,45.5030],[-73.5900,45.5030],[-73.5900,45.5000]];
await restore(JSON.stringify({app:'boise-mercier',v:1,trails:[],notes:[],types:[],myLots:{ids:['Test'],access:[],shapes:{Test:[[sq]]},merged:{},bounds:[[45.5,-73.59],[45.503,-73.586]]}}));
$('recBtn').click();
return [...lots.keys()].join() + ' uid=' + uid();
