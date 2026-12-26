const fs = require('node:fs/promises');
const path = require('node:path');
const assert = require('node:assert/strict');
const runtime = path.dirname(path.dirname(process.execPath));
const root = path.resolve(__dirname, '..');
const {chromium} = require(require.resolve('playwright', {paths:[path.join(root,'web'),runtime]}));
const {spawn,spawnSync}=require('node:child_process');
const net=require('node:net');
const exists=require('node:fs').existsSync;
const artifacts = path.join(root, 'app_data', 'browser-check', Date.now()+'-'+Math.random().toString(16).slice(2));
let url = process.env.DAWA_TEST_URL;
// Dummy credentials are only used in the fresh, disposable test database.
let password = 'Browser-Only-Test-2026';
let server=null,browser=null,serverLog='';
function stopServer(){if(!server)return;if(process.platform==='win32')spawnSync('taskkill',['/PID',String(server.pid),'/T','/F'],{windowsHide:true,stdio:'ignore'});else server.kill('SIGTERM');server=null;}
const names = ['Pharmacy Tester','Stock Owner'];
(async()=>{
  await fs.mkdir(artifacts,{recursive:true});
  if(url){
    const target=new URL(url);
    assert(['localhost','127.0.0.1'].includes(target.hostname)&&target.protocol==='http:'&&target.port!=='8765',
      'DAWA_TEST_URL must point to a disposable local test installation, not the app on port 8765.');
  }else{
    const listener=net.createServer();
    await new Promise(resolve=>listener.listen(0,'127.0.0.1',resolve));
    const port=listener.address().port;
    await new Promise(resolve=>listener.close(resolve));
    url='http://127.0.0.1:'+port;
    const venv=path.join(root,'.venv',process.platform==='win32'?'Scripts/python.exe':'bin/python');
    const python=process.env.DAWA_TEST_PYTHON||(exists(venv)?venv:'python');
    server=spawn(python,['-m','uvicorn','backend.main:app','--host','127.0.0.1','--port',String(port),'--no-access-log'],
      {cwd:root,env:{...process.env,DAWARAKSHAK_DB:path.join(artifacts,'test.sqlite3')},windowsHide:true,stdio:['ignore','ignore','pipe']});
    server.stderr.on('data',chunk=>{serverLog=(serverLog+chunk.toString()).slice(-20000)});
    server.on('error',error=>{serverLog+=error.message});
  }
  const edge='C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
  const executable=process.env.DAWA_BROWSER_EXECUTABLE||(process.platform==='win32'&&exists(edge)?edge:undefined);
  browser=await chromium.launch({...(executable?{executablePath:executable}:{}),headless:process.env.DAWA_HEADED!=='1'});
  const fixture=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAKAAAABkCAIAAACO1KzYAAABBElEQVR4nO3RwQnAIADAQO3+f/+u4XKdQoRwN0Egc5096PpeB3CXwXEGxxkcZ3CcwXEGxxkcZ3CcwXEGxxkcZ3CcwXEGxxkcZ3CcwXEGxxkcZ3CcwXEGxxkcZ3CcwXEGxxkcZ3CcwXEGxxkcZ3CcwXEGxxkcZ3CcwXEGxxkcZ3CcwXEGxxkcZ3CcwXEGxxkcZ3CcwXEGxxkcZ3CcwXEGxxkcZ3CcwXEGxxkcZ3CcwXEGxxkcZ3CcwXEGxxkcZ3CcwXEGxxkcZ3CcwXEGxxkcZ3CcwXEGxxkcZ3CcwXEGxxkcZ3CcwXEGxxkcZ3CcwXEGxxkcZ3CcwXEGxxkcZ3CcwXEGxxkcZ3CcwXEGxxkcZ3CcwXEGj7YfMCgCvJC6LWsAAAAASUVORK5CYII=','base64');
  await fs.writeFile(path.join(artifacts,'fixture-package.png'),fixture);
  const page=await browser.newPage({viewport:{width:1440,height:1000},acceptDownloads:true});
  page.setDefaultTimeout(12000);
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  async function login(username){
    // Registration has the same field labels; wait for its replacement before typing.
    await page.getByRole('heading',{name:'Sign in to DawaRakshak',exact:true}).waitFor();
    await page.getByRole('radio',{name:username==='admin'?'Administrator':'Pharmacy team',exact:true}).check();
    await page.getByLabel('Username',{exact:true}).fill(username);
    await page.getByLabel('Password',{exact:true}).fill(password);
    await page.getByRole('button',{name:'Sign in',exact:true}).click();
    await page.getByRole('navigation',{name:'Main',exact:true}).waitFor();
  }
  async function logout(){await page.getByRole('button',{name:'Sign out',exact:true}).click();await page.getByRole('heading',{name:'Sign in to DawaRakshak',exact:true}).waitFor();}
  async function nav(name){await page.getByRole('navigation',{name:'Main',exact:true}).getByRole('link',{name,exact:false}).click();await page.getByRole('heading',{name:name==='Settings'?'Workspace settings':name,exact:true,level:1}).waitFor();}
  async function importFile(payload){
    await nav('Inventory');
    await page.getByLabel('Choose inventory CSV',{exact:true}).setInputFiles(payload);
    await page.getByRole('heading',{name:'Match your columns'}).waitFor();
    return;
  }
  async function previewAndApply(){
    await page.getByRole('button',{name:'Preview import',exact:true}).click();
    await page.getByRole('heading',{name:'Import preview'}).waitFor();
    await page.getByRole('button',{name:'Apply import and screen stock',exact:true}).click();
    await page.getByText('Stock import applied.',{exact:true}).waitFor();
  }
  async function addUser(username,name,role){
    await page.getByLabel('Full name',{exact:true}).fill(name);
    await page.getByLabel('Username',{exact:true}).fill(username);
    await page.getByLabel('Initial password',{exact:true}).fill(password);
    await page.getByLabel('Account role',{exact:true}).selectOption(role);
    await page.getByRole('button',{name:'Create account',exact:true}).click();
    await page.locator('.users-list').getByText(username,{exact:true}).waitFor();
  }
  try{
    for(let attempt=0;attempt<40;attempt++){try{const r=await fetch(url+'/api/health');if(r.ok)break;}catch{} await new Promise(resolve=>setTimeout(resolve,250));}
    await page.goto(url+'/pharmacy/inventory');
    await page.getByRole('heading',{name:'Sign in to DawaRakshak',exact:true}).waitFor();
    assert.equal(new URL(page.url()).pathname,'/login');
    assert.equal(new URL(page.url()).searchParams.get('next'),'/pharmacy/inventory');
    assert.equal(await page.getByLabel('Your full name',{exact:true}).count(),0);
    assert.equal(await page.getByRole('radio',{name:'Pharmacy team',exact:true}).isChecked(),true);
    assert.equal(await page.getByRole('radio',{name:'Administrator',exact:true}).isVisible(),true);
    await page.getByRole('button',{name:'Show password',exact:true}).click();
    assert.equal(await page.getByLabel('Password',{exact:true}).getAttribute('type'),'text');
    await page.getByRole('button',{name:'Hide password',exact:true}).click();
    await page.screenshot({path:path.join(artifacts,'login.png'),fullPage:true});
    await page.getByRole('link',{name:'Create account',exact:true}).click();
    await page.getByRole('heading',{name:'Set up your workspace'}).waitFor();
    assert.equal(new URL(page.url()).pathname,'/setup');
    await page.getByRole('link',{name:'Back to sign in',exact:true}).click();
    await page.getByRole('heading',{name:'Sign in to DawaRakshak',exact:true}).waitFor();
    await page.getByRole('link',{name:'Set up workspace',exact:true}).click();
    await page.getByRole('heading',{name:'Set up your workspace'}).waitFor();
    await page.getByLabel('Your full name',{exact:true}).fill(names[0]);
    await page.getByLabel('Username',{exact:true}).fill('admin');
    await page.getByLabel('Password',{exact:true}).fill(password);
    await page.getByLabel('Confirm password',{exact:true}).fill('Mismatched-Password-2026');
    await page.getByRole('button',{name:'Create workspace',exact:true}).click();
    await page.getByText('The passwords do not match. Please enter them again.',{exact:true}).waitFor();
    await page.getByLabel('Confirm password',{exact:true}).fill(password);
    await page.getByRole('button',{name:'Create workspace',exact:true}).click();
    await page.getByRole('heading',{name:'Inventory',exact:true,level:1}).waitFor();
    console.log('PASS dedicated login/setup routes, password visibility, confirmation and deep-link return');
    await nav('Settings');
    await addUser('owner',names[1],'staff');
    console.log('PASS create staff account');
    await logout();
    await page.getByRole('radio',{name:'Administrator',exact:true}).check();
    await page.getByLabel('Username',{exact:true}).fill('owner');
    await page.getByLabel('Password',{exact:true}).fill(password);
    await page.getByRole('button',{name:'Sign in',exact:true}).click();
    await page.getByText('This account does not have administrator access. Choose Pharmacy team to sign in.',{exact:true}).waitFor();
    assert.equal(await page.getByRole('navigation',{name:'Main',exact:true}).count(),0);
    await page.getByRole('radio',{name:'Pharmacy team',exact:true}).check();
    assert.equal(await page.getByLabel('Password',{exact:true}).inputValue(),'');
    assert.equal(await page.getByRole('alert').count(),0);
    await login('owner');
    assert((await page.locator('.account-menu').innerText()).includes('Pharmacy staff'));
    await logout();
    await page.getByLabel('Username',{exact:true}).fill('admin');
    await page.getByLabel('Password',{exact:true}).fill(password);
    await page.getByRole('button',{name:'Sign in',exact:true}).click();
    await page.getByText('This is an administrator account. Choose Administrator to sign in.',{exact:true}).waitFor();
    assert.equal(await page.getByRole('navigation',{name:'Main',exact:true}).count(),0);
    await login('admin');
    assert((await page.locator('.account-menu').innerText()).includes('Administrator'));
    await nav('Settings');
    await page.getByRole('heading',{name:'Staff accounts',exact:true}).waitFor();
    await logout();
    console.log('PASS Administrator and Pharmacy team sign-in, access mismatch guidance and assigned role display');
    await page.getByRole('link',{name:'Create account',exact:true}).click();
    await page.getByRole('heading',{name:'Create your account',exact:true}).waitFor();
    assert.equal(new URL(page.url()).pathname,'/register');
    assert.equal(await page.getByRole('combobox').count(),0);
    await page.getByLabel('Your full name',{exact:true}).fill('Personal Account Tester');
    await page.getByLabel('Username',{exact:true}).fill('personal');
    await page.getByLabel('Password',{exact:true}).fill(password);
    await page.getByLabel('Confirm password',{exact:true}).fill('Different-Password-2026');
    await page.getByRole('button',{name:'Create account',exact:true}).click();
    await page.getByText('The passwords do not match. Please enter them again.',{exact:true}).waitFor();
    await page.getByLabel('Confirm password',{exact:true}).fill(password);
    await page.screenshot({path:path.join(artifacts,'registration.png'),fullPage:true});
    await page.getByRole('button',{name:'Create account',exact:true}).click();
    await page.getByRole('heading',{name:'Account created',exact:true}).waitFor();
    await page.getByRole('link',{name:'Go to sign in',exact:true}).click();
    assert.equal(await page.getByLabel('Username',{exact:true}).inputValue(),'personal');
    await page.getByLabel('Password',{exact:true}).fill(password);
    await page.getByRole('button',{name:'Sign in',exact:true}).click();
    await page.getByText('Your account is awaiting administrator approval. Please contact your workspace administrator.',{exact:true}).waitFor();
    assert.equal(await page.getByRole('navigation',{name:'Main',exact:true}).count(),0);
    await page.getByRole('link',{name:'Create account',exact:true}).click();
    await page.getByLabel('Your full name',{exact:true}).fill('Duplicate Tester');
    await page.getByLabel('Username',{exact:true}).fill('PERSONAL');
    await page.getByLabel('Password',{exact:true}).fill(password);
    await page.getByLabel('Confirm password',{exact:true}).fill(password);
    await page.getByRole('button',{name:'Create account',exact:true}).click();
    await page.getByText('That username is already in use. Please choose another username.',{exact:true}).waitFor();
    await page.getByRole('link',{name:'Back to sign in',exact:true}).click();
    await login('admin');await nav('Settings');
    const pendingAccount=page.locator('.user-row').filter({hasText:'personal'});
    await pendingAccount.getByText('personal · Awaiting approval',{exact:true}).waitFor();
    await page.getByLabel('Role for personal',{exact:true}).selectOption('staff');
    await pendingAccount.getByRole('button',{name:'Approve account',exact:true}).click();
    await page.getByRole('button',{name:'Approve account',exact:true}).waitFor({state:'detached'});
    await logout();await login('personal');await nav('Settings');
    await page.getByRole('heading',{name:'Account permissions',exact:true}).waitFor();
    assert.equal(await page.getByRole('heading',{name:'Staff accounts',exact:true}).count(),0);
    assert.equal(await page.getByRole('heading',{name:'Create your account',exact:true}).count(),0);
    await logout();await login('admin');await nav('Inventory');
    console.log('PASS personal registration, duplicate handling, administrator approval and sign-in with assigned staff permissions');
    const stock='ERP Code,Trade Name,Generic,Potency,Form,Storage,Maker,Price\nA1,Olvance,Olmesartan,20 mg,Tablet,A-02,Test Manufacturer,99\nA2,Oleanz,Olanzapine,5 mg,Tablet,A-02,Test Manufacturer,99\n';
    await importFile({name:'erp-export.csv',mimeType:'text/csv',buffer:Buffer.from(stock)});
    const mapping={'ERP Code':'item_code','Trade Name':'medicine_name','Generic':'ingredient','Potency':'strength','Form':'dosage_form','Storage':'shelf','Maker':'manufacturer','Price':''};
    for(const [h,value]of Object.entries(mapping))await page.getByLabel('Map '+h,{exact:true}).selectOption(value);
    await page.getByLabel('Mapping name',{exact:true}).fill('Hospital ERP');
    await page.getByRole('button',{name:'Save mapping',exact:true}).click();
    await page.getByText('Column mapping saved.',{exact:true}).waitFor();
    await page.getByLabel('Saved mapping',{exact:true}).selectOption({label:'Hospital ERP'});
    await previewAndApply();
    await page.screenshot({path:path.join(artifacts,'inventory.png'),fullPage:true});
    console.log('PASS mapping, saved profile, preview and import');
    await nav('Review queue');
    await page.locator('.queue-item').filter({hasText:'Olvance'}).click();
    assert.equal(await page.getByLabel('Reviewer name',{exact:true}).inputValue(),names[0]);
    await page.getByRole('radio',{name:'Confirm pair',exact:false}).check();
    await page.getByRole('textbox',{name:'Review note',exact:false}).fill('Checked the actual stock records in this software test.');
    await page.getByRole('button',{name:'Save decision',exact:true}).click();
    await page.getByText('Review saved.',{exact:true}).waitFor();
    await page.screenshot({path:path.join(artifacts,'review.png'),fullPage:true});
    await nav('LASA register');
    const reportEvent=page.waitForEvent('download');
    await page.getByRole('link',{name:'Download CSV',exact:true}).click();
    const report=await reportEvent;await report.saveAs(path.join(artifacts,'lasa-register.csv'));
    const csv=await fs.readFile(path.join(artifacts,'lasa-register.csv'),'utf8');assert(csv.includes('Olvance')&&csv.includes(names[0]));
    console.log('PASS authenticated review and LASA CSV download');
    await nav('Follow-up actions');
    await page.getByLabel('Action medicine pair',{exact:true}).selectOption({label:'Olvance / Oleanz'});
    await page.getByLabel('Assigned to',{exact:true}).selectOption({label:'Stock Owner · staff'});
    await page.getByLabel('Action to carry out',{exact:true}).fill('Check the two shelf labels against the original cartons.');
    await page.getByRole('button',{name:'Assign action',exact:true}).click();
    await page.getByText('Action assigned. It is listed in the register below.',{exact:true}).waitFor();
    await logout();await login('owner');
    await nav('Follow-up actions');
    await page.getByRole('button',{name:'Record completion',exact:true}).click();
    await page.getByLabel('What was done? Include the location and evidence.',{exact:true}).fill('Both bins checked against the original cartons, recorded in this software test.');
    await page.getByRole('button',{name:'Save completion',exact:true}).click();
    await page.locator('.status-pill.completed').waitFor();
    assert.equal(await page.getByRole('button',{name:'Verify action',exact:true}).count(),0);
    await logout();await login('admin');
    await nav('Follow-up actions');
    await page.getByRole('button',{name:'Verify action',exact:true}).click();
    await page.getByLabel('What did you check independently?',{exact:true}).fill('Independently checked both shelf labels and completion evidence.');
    await page.getByRole('button',{name:'Confirm verification',exact:true}).click();
    await page.locator('.status-pill.verified').waitFor();
    await page.screenshot({path:path.join(artifacts,'actions.png'),fullPage:true});
    const actionsDownload=page.waitForEvent('download');await page.getByRole('link',{name:'Download actions',exact:true}).click();await(await actionsDownload).saveAs(path.join(artifacts,'actions.csv'));
    console.log('PASS assignment, staff completion, independent verification and export');
    const png=await fs.readFile(path.join(artifacts,'fixture-package.png'));
    await nav('Package photos');
    await page.getByLabel('Photo stock item',{exact:true}).selectOption('A1');
    await page.getByLabel('Manufacturer',{exact:true}).fill('Test Manufacturer');
    await page.getByLabel('Package version / identifier',{exact:true}).fill('Carton-v1');
    await page.getByLabel('Upload package photo',{exact:true}).setInputFiles({name:'package.png',mimeType:'image/png',buffer:png});
    await page.getByRole('button',{name:'Save package photo',exact:true}).click();
    await page.getByText('Package photo saved. Affected pairs and actions have returned for review.',{exact:true}).waitFor();
    await page.getByLabel('Package version / identifier',{exact:true}).fill('Carton-v2');
    await page.getByLabel('Upload package photo',{exact:true}).setInputFiles({name:'package.png',mimeType:'image/png',buffer:png});
    await page.getByRole('button',{name:'Save package photo',exact:true}).click();
    await page.getByRole('heading',{name:'Previous version',exact:true}).waitFor();
    await page.screenshot({path:path.join(artifacts,'photos.png'),fullPage:true});
    await nav('Follow-up actions');await page.locator('.status-pill.open').waitFor();
    await nav('Review queue');
    await page.locator('.queue-item').filter({hasText:'Olvance'}).click();
    await page.getByText('What changed in stock',{exact:true}).waitFor();
    await page.getByText('Package photo',{exact:true}).first().waitFor();
    console.log('PASS versioned package photos and automatic review/action reopening');
    await nav('Evidence & screening');
    await page.getByLabel('Labelled pair CSV',{exact:true}).setInputFiles({name:'labels.csv',mimeType:'text/csv',buffer:Buffer.from('name_a,name_b,expected\nCisplatin,Carboplatin,1\nAspirin,Metformin,0\n')});
    await page.getByRole('button',{name:'Run screening test',exact:true}).click();
    await page.getByText('These results apply only to the uploaded labels.',{exact:false}).waitFor();
    await nav('Settings');
    const before=await page.locator('.backup-list > div').count();
    await page.getByRole('button',{name:'Create backup',exact:true}).click();
    await page.getByText('Backup created. Download it below.',{exact:true}).waitFor();
    await page.waitForFunction(n=>document.querySelectorAll('.backup-list > div').length>n,before);
    const backupEvent=page.waitForEvent('download');await page.locator('.backup-list > div').first().getByRole('link',{name:'Download',exact:true}).click();
    const backup=await backupEvent;const backupPath=path.join(artifacts,'browser-tested.sqlite3');await backup.saveAs(backupPath);
    await addUser('temporary','Temporary Tester','staff');
    await page.getByText('Restore a downloaded backup',{exact:true}).click();
    await page.getByLabel('DawaRakshak backup',{exact:false}).setInputFiles(backupPath);
    await page.getByLabel('Type RESTORE to confirm',{exact:true}).fill('RESTORE');
    await page.getByLabel('Your administrator password',{exact:true}).fill(password);
    await page.getByRole('button',{name:'Restore backup and sign out',exact:true}).click();
    await page.getByRole('heading',{name:'Sign in to DawaRakshak',exact:true}).waitFor();
    await login('admin');await nav('Settings');
    assert.equal(await page.locator('.users-list').getByText('temporary',{exact:true}).count(),0);
    await page.screenshot({path:path.join(artifacts,'settings.png'),fullPage:true});
    console.log('PASS source benchmark, backup download, restoration and session invalidation');
    // Exercise the visible password-change form and sign in with the new password.
    await page.getByLabel('Current password',{exact:true}).fill(password);
    const changedPassword='Changed-Browser-Password-2026';
    await page.getByLabel('New password',{exact:true}).fill(changedPassword);
    await page.getByRole('button',{name:'Change password and sign out',exact:true}).click();
    await page.getByRole('heading',{name:'Sign in to DawaRakshak',exact:true}).waitFor();
    password=changedPassword;
    await login('admin');
    console.log('PASS password change and reauthentication');
    await logout();
    assert.equal(new URL(page.url()).pathname,'/login');
    await page.goto(url+'/setup');
    await page.getByRole('heading',{name:'Sign in to DawaRakshak',exact:true}).waitFor();
    assert.equal(new URL(page.url()).pathname,'/login');
    assert.equal(await page.getByRole('button',{name:'Create workspace',exact:true}).count(),0);
    await page.getByRole('button',{name:'Trouble signing in?',exact:true}).click();
    await page.getByText('Contact your workspace administrator to check your username or reset your password.',{exact:true}).waitFor();
    await page.getByLabel('Username',{exact:true}).fill('admin');
    await page.getByLabel('Password',{exact:true}).fill('Incorrect-Password-2026');
    await page.getByRole('button',{name:'Sign in',exact:true}).click();
    await page.getByText('The username or password is incorrect.',{exact:true}).waitFor();
    for(const viewport of [{width:390,height:844},{width:768,height:1024}]){
      await page.setViewportSize(viewport);
      for(const portal of ['Administrator','Pharmacy team']){
        await page.getByRole('radio',{name:portal,exact:true}).check();
        const bounds=await page.evaluate(()=>({scroll:document.documentElement.scrollWidth,width:innerWidth}));
        assert(bounds.scroll<=bounds.width+1,'Horizontal overflow on '+portal+' login');
      }
    }
    await page.screenshot({path:path.join(artifacts,'login-mobile.png'),fullPage:true});
    await page.goto(url+'/login?next='+encodeURIComponent('https://example.com'));
    await login('admin');
    assert.equal(new URL(page.url()).origin,new URL(url).origin);
    assert.equal(new URL(page.url()).pathname,'/practice/review');
    console.log('PASS sign-out routing, setup lockout, invalid credentials, responsive login and local-only return');

    for(const viewport of [{width:390,height:844},{width:768,height:1024}]){
      await page.setViewportSize(viewport);
      for(const name of ['Inventory','Review queue','LASA register','Follow-up actions','Package photos','Evidence & screening','Settings']){
      await nav(name);
      const width=await page.evaluate(()=>({scroll:document.documentElement.scrollWidth,width:innerWidth}));
      assert(width.scroll<=width.width+1,'Horizontal overflow on '+name+': '+JSON.stringify(width));
    }
      }
    await page.screenshot({path:path.join(artifacts,'mobile.png'),fullPage:true});
    assert.deepEqual(errors,[]);
    console.log('PASS mobile layouts and zero browser runtime errors');
  }catch(error){await page.screenshot({path:path.join(artifacts,'failure.png'),fullPage:true});console.error(error);process.exitCode=1}
  finally{await browser.close()}
})().catch(error=>{console.error(error);if(serverLog)console.error(serverLog);process.exitCode=1}).finally(()=>stopServer());
