import fs from 'node:fs'
export const seed=`Carrot|කැරට්|karat|480|kg
Potato|අල|ala|320|kg
Beans|බෝංචි|bonchi|800|kg
Big Onion|ලොකු ලූනු|loku lunu|280|kg
Tomato|තක්කාලි|thakkali|360|kg
Green Chilli|අමු මිරිස්|amu miris|950|kg
Coconut|පොල්|pol|150
Cabbage|ගෝවා|gowa|320|kg
Pumpkin|වට්ටක්කා|wattakka|180|kg
Lime|දෙහි|dehi|620|kg
Banana|කෙසෙල්|kesel|220|kg
Papaya|පැපොල්|papol|250|kg
Sugar|සීනි|seeni sini|290|kg
Red Dhal|රතු පරිප්පු|parippu paripu|340|kg
Samba Rice|සම්බා සහල්|samba haal sahal|260|kg
Coconut Oil|පොල් තෙල්|pol thel|680|L
Salt|ලුණු|lunu|120
Flour|පිටි|piti|210|kg
Tea|තේ|the|350
Pepper|ගම්මිරිස්|gammiris|230
Turmeric|කහ|kaha|110
Chilli powder|මිරිස් කුඩු|miris kudu|240
Noodles|නූඩ්ල්ස්|nudles|290
Egg|බිත්තර|biththara|45
Munchee Cream Cracker 490g|මන්චි ක්‍රීම් ක්‍රැකර්|munchee|450
Maliban Cream Cracker|මැලිබන් ක්‍රීම් ක්‍රැකර්|maliban|450
Marie Biscuits|මාරි බිස්කට්|maari|130
Bread|පාන්|paan|140
Fish Bun|මාළු පාන්|malu paan|100
Cake|කේක්|kek|460
Milk Powder|කිරිපිටි|kiripiti|1150
Fresh Milk|නැවුම් කිරි|kiri|480
Yoghurt|යෝගට්|yogat|90
Butter|බටර්|batar|850
Water|වතුර|wathura|100
Orange Juice|දොඩම් යුෂ|dodam dodam|250
Ginger Beer|ඉඟුරු බියර්|inguru|180
Soap|සබන්|saban|180
Detergent|රෙදි සෝදන කුඩු|redi|320
Toothpaste|දන්තාලේප|danthalepa|290
Tissue|ටිෂූ|tishu|180`.split('\n').map((line,i)=>{
const [name,si,aliases,n,unit='Each']=line.split('|'),price=+n
return {image:fs.existsSync('public/'+i+'.jpg')?'/'+i+'.jpg':'',id:'sku'+i,name,si,aliases,price,cost:Math.floor(price*.75),mrp:i===2?900:i===24?490:price,unit,barcode:String(4790000000100+i),category:i<12?'Produce':i<24?'Pantry':i<30?'Bakery':i<34?'Dairy':i<37?'Drinks':'Household',min:5,qty:50}
})
