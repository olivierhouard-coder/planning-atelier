(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const endpoint = '/api/expertises';
  let items = [], editing = null, busy = false, unlocked = false, refreshId = 0;
  const statuses = {planned:'Prévu',done:'Effectué',cancelled:'Annulé'};
  const setStatus = text => { $('expertStatus').textContent = text; };
  const localToday = () => new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  const dateLabel = value => new Intl.DateTimeFormat('fr-FR',{weekday:'long',day:'numeric',month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(value+'T12:00:00Z'));
  async function api(url, method='GET', body) {
    const response = await fetch(url,{method,credentials:'same-origin',cache:'no-store',...(body===undefined?{}:{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})});
    const data = await response.json().catch(()=>({}));
    if (!response.ok) { const error = new Error(data.error||'Connexion indisponible. Réessaie.'); error.status=response.status; throw error; }
    return data;
  }
  function showAccess(active, configured=true) {
    unlocked=active;
    $('expertLogin').hidden=active||!configured;
    $('expertContent').hidden=!active;
    $('newExpertise').hidden=!active;
    if (!active) {
      refreshId++; items=[]; $('expertList').replaceChildren(); $('expertSummary').textContent='';
      if ($('expertDialog').open) $('expertDialog').close();
      $('expertForm').reset(); editing=null;
    }
  }
  function el(tag, className='', text='') {const node=document.createElement(tag); if(className)node.className=className; if(text)node.textContent=text; return node;}
  function render() {
    const today=localToday(), filter=$('expertFilter').value;
    const list=items.filter(item=>filter==='all'||(filter==='today'?item.appointment_date===today:item.appointment_date>=today&&item.status==='planned'));
    const planned=items.filter(item=>item.status==='planned'&&item.appointment_date>=today);
    $('expertSummary').textContent=`${planned.filter(item=>item.appointment_date===today).length} prévu(s) aujourd’hui · ${planned.length} à venir, aujourd’hui inclus`;
    const container=$('expertList'); container.replaceChildren();
    let lastDate, section;
    for (const item of list) {
      if(lastDate!==item.appointment_date){lastDate=item.appointment_date;section=el('section','expert-day');section.append(el('h3','',dateLabel(lastDate)));container.append(section);}
      const row=el('article','expert-row');const details=el('div','expert-details');
      details.append(el('strong','',item.vehicle_info));
      const meta=[item.plate,item.expert].filter(Boolean).join(' · ');if(meta)details.append(el('p','',meta));
      if(item.notes)details.append(el('p','',item.notes));
      details.append(el('span','expert-badge '+item.status,statuses[item.status]||'Prévu'));
      const button=el('button','','Modifier');button.type='button';button.addEventListener('click',()=>openForm(item));
      row.append(el('div','expert-time',item.appointment_time),details,button);section.append(row);
    }
    if(!list.length)container.append(el('p','expert-panel','Aucun rendez-vous dans cette vue.'));
  }
  async function refresh() {
    const id=++refreshId;
    try {const result=await api(endpoint);if(!unlocked||id!==refreshId)return; if(!Array.isArray(result))throw new Error('Réponse inattendue du planning.');items=result;render();setStatus('');}
    catch(error){if(id!==refreshId)return;if(error.status===401)showAccess(false);setStatus(error.message);}
  }
  async function checkSession() {
    try {const session=await api('/api/todo-access');showAccess(session.authenticated,session.configured);if(session.authenticated)await refresh();else setStatus(session.configured?'Identifie-toi avec ton code privé habituel.':'Le code privé du planning n’est pas configuré.');}
    catch(error){showAccess(false,false);setStatus(error.message);}
  }
  $('expertLogin').addEventListener('submit',async event=>{event.preventDefault();const button=event.currentTarget.querySelector('button');button.disabled=true;const key=$('expertKey').value;$('expertKey').value='';try{await api('/api/todo-access','POST',{key});showAccess(true);await refresh();}catch(error){setStatus(error.message);}finally{button.disabled=false;}});
  $('expertLock').addEventListener('click',async()=>{try{await api('/api/todo-access','DELETE');showAccess(false);setStatus('Accès verrouillé.');}catch(error){setStatus(error.message);}});
  $('expertRefresh').addEventListener('click',refresh);
  $('expertFilter').addEventListener('change',render);
  function openForm(item=null) {
    if(!unlocked||busy)return;
    editing=item; $('expertForm').reset(); $('expertFormStatus').textContent='';
    $('expertFormTitle').textContent=item?'Modifier le RDV expertise':'Nouveau RDV expertise';
    $('expertDate').value=item?.appointment_date||localToday();$('expertTime').value=item?.appointment_time||'09:00';
    $('expertVehicle').value=item?.vehicle_info||'';$('expertPlate').value=item?.plate||'';$('expertName').value=item?.expert||'';$('expertNotes').value=item?.notes||'';$('expertAppointmentStatus').value=item?.status||'planned';
    $('expertDelete').hidden=!item;$('expertDialog').showModal();
  }
  $('newExpertise').addEventListener('click',()=>openForm());
  for(const id of ['expertClose','expertCancel'])$(id).addEventListener('click',()=>{if(!busy)$('expertDialog').close();});
  $('expertDialog').addEventListener('cancel',event=>{if(busy)event.preventDefault();});
  async function mutate(method,body){if(busy)return;busy=true;const buttons=$('expertForm').querySelectorAll('button');buttons.forEach(b=>b.disabled=true);$('expertFormStatus').textContent='Enregistrement…';try{await api(endpoint,method,body);$('expertDialog').close();await refresh();}catch(error){if(error.status===401){showAccess(false);setStatus(error.message);}else{$('expertFormStatus').textContent=error.message;if(error.status===409)await refresh();}}finally{busy=false;buttons.forEach(b=>b.disabled=false);}}
  $('expertForm').addEventListener('submit',event=>{event.preventDefault();const body={appointment_date:$('expertDate').value,appointment_time:$('expertTime').value,vehicle_info:$('expertVehicle').value,plate:$('expertPlate').value,expert:$('expertName').value,notes:$('expertNotes').value,status:$('expertAppointmentStatus').value};if(editing)Object.assign(body,{id:editing.id,revision:editing.revision});mutate(editing?'PUT':'POST',body);});
  $('expertDelete').addEventListener('click',()=>{if(editing&&confirm('Supprimer définitivement ce rendez-vous expertise ?'))mutate('DELETE',{id:editing.id,revision:editing.revision});});
  window.addEventListener('focus',()=>{if(unlocked&&!busy)refresh();});
  setInterval(()=>{if(unlocked&&!document.hidden&&!busy)refresh();},60000);
  checkSession();
})();
