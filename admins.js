(function(){
'use strict';
const T=window.TPA,$=T.$,sec=document.createElement('section');
sec.innerHTML=`<h3>Administrator accounts</h3>
<p class="hint">Up to 10 administrators, each with their own username and password (at least 8 characters).</p>
<div class="bar"><label class="fl">New username<input id="aU" autocomplete="off"></label><label class="fl">Password<input id="aP" type="password" autocomplete="new-password"></label><button id="aAdd">ADD ADMINISTRATOR</button></div>
<div class="wrap"><table><thead><tr><th>Username</th><th>Created</th><th></th></tr></thead><tbody id="aBody"></tbody></table></div>`;
async function load(){
  try{
    const list=await T.api('admins'),b=$('aBody');b.replaceChildren();
    list.forEach(a=>{
      const tr=document.createElement('tr');
      [a.username+(a.you?' (you)':''),a.created].forEach(v=>{const td=document.createElement('td');td.textContent=v;tr.appendChild(td);});
      const td=document.createElement('td');
      td.appendChild(T.btn('Change password','s',async()=>{
        const p=prompt('New password for '+a.username+' (at least 8 characters):');if(!p)return;
        try{await T.api('setadminpw',{id:a.id,password:p});T.msg('Password changed for '+a.username+'.');}catch(e){T.fail(e);}
      }));
      if(!a.you)td.appendChild(T.btn('Remove','d',async()=>{
        if(!confirm('Remove administrator '+a.username+'?'))return;
        try{await T.api('removeadmin',{id:a.id});T.msg(a.username+' removed.');load();}catch(e){T.fail(e);}
      }));
      tr.appendChild(td);b.appendChild(tr);
    });
  }catch(e){T.fail(e);}
}
T.addTab('adm','Admins',sec,load);
$('aAdd').onclick=async()=>{
  $('aAdd').disabled=true;
  try{await T.api('addadmin',{username:$('aU').value,password:$('aP').value});T.msg('Administrator added: '+$('aU').value);$('aU').value='';$('aP').value='';load();}
  catch(e){T.fail(e);}finally{$('aAdd').disabled=false;}
};
})();
