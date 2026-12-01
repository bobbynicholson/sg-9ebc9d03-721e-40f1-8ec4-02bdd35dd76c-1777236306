import React from "react";
import {render, screen, fireEvent, waitFor} from "@testing-library/react";
import {MessageComposer} from "@/components/messaging/MessageComposer";
import {composeEmail} from "@/lib/composeEmail";

jest.mock("@/hooks/use-toast",()=>({useToast:()=>({toast:jest.fn()})}));
jest.mock("@/lib/composeEmail",()=>({composeEmail:{gmailUrl:jest.fn(()=>"https://mail.google.com/draft"),outlookUrl:jest.fn(()=>"https://outlook.live.com/draft"),mailto:jest.fn(()=>"mailto:client@example.com"),copyToClipboard:jest.fn(async()=>true)}}));
jest.mock("@/components/messaging/WhatsAppButton",()=>({WhatsAppButton:({onSent}:{onSent?:()=>void})=><button onClick={onSent}>Prepare WhatsApp draft</button>}));

const props={title:"Email lead",contextLabel:"This lead",contextRows:[],recipient:{name:"Training client",email:"client@example.com"},template:{subject:"Enquiry",body:"Hello"},onClose:jest.fn()};
const originalFetch=global.fetch;
afterEach(()=>{global.fetch=originalFetch;jest.restoreAllMocks();jest.clearAllMocks();});

it("copying the prepared email does not mark the lead contacted",async()=>{
 const sent=jest.fn();render(<MessageComposer {...props} onSent={sent}/>);fireEvent.click(screen.getByRole("button",{name:"Copy"}));
 await screen.findByRole("button",{name:"Copied!"});expect(composeEmail.copyToClipboard).toHaveBeenCalled();expect(sent).not.toHaveBeenCalled();
});
it.each(["Open in Gmail","Open in Outlook"])("%s prepares an external draft without marking the lead contacted",(name)=>{
 const sent=jest.fn();const open=jest.spyOn(window,"open").mockImplementation(()=>null);render(<MessageComposer {...props} onSent={sent}/>);fireEvent.click(screen.getByRole("button",{name}));expect(open).toHaveBeenCalled();expect(sent).not.toHaveBeenCalled();
});
it("preparing a WhatsApp draft does not mark the lead contacted",()=>{
 const sent=jest.fn();render(<MessageComposer {...props} recipient={{...props.recipient,phone:"+15550100123"}} whatsapp={{kind:"client",ctx:{} as any}} onSent={sent}/>);fireEvent.click(screen.getByRole("button",{name:"Prepare WhatsApp draft"}));expect(sent).not.toHaveBeenCalled();
});
it("a successful platform send notifies the caller once",async()=>{
 global.fetch=jest.fn(async()=>({ok:true,json:async()=>({success:true})})) as any;const sent=jest.fn();render(<MessageComposer {...props} directEmail={{companyId:"training-company"}} onSent={sent}/>);fireEvent.click(screen.getByRole("button",{name:"Send directly"}));await waitFor(()=>expect(sent).toHaveBeenCalledWith("direct"));expect(sent).toHaveBeenCalledTimes(1);
});
it("a failed platform send preserves the draft and does not mark the lead contacted",async()=>{
 global.fetch=jest.fn(async()=>({ok:false,json:async()=>({error:"Sender unavailable"})})) as any;const sent=jest.fn();render(<MessageComposer {...props} directEmail={{companyId:"training-company"}} onSent={sent}/>);fireEvent.click(screen.getByRole("button",{name:"Send directly"}));await screen.findByRole("alert");expect(sent).not.toHaveBeenCalled();expect(screen.getByDisplayValue("Hello")).toBeInTheDocument();
});
